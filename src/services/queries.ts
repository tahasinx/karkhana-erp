import { asc, desc, eq, ilike, or, sql } from "drizzle-orm";
import { auditLog, getDb, invoices, items, parties, purchaseOrders, salesLines, salesOrders, users, workOrders } from "@/db";
import { can, type User } from "@/lib/permissions";

export async function historyOf(docNo: string) {
  return getDb().select({ id: auditLog.id, action: auditLog.action, params: auditLog.params, name: users.name, at: auditLog.createdAt })
    .from(auditLog).innerJoin(users, eq(users.id, auditLog.userId)).where(eq(auditLog.docNo, docNo)).orderBy(desc(auditLog.id));
}

/** Shares the finished stock in each warehouse out to the orders that ship from it, earliest promise first. */
export async function readiness(today: string) {
  const db = getDb();
  const levels = await stockByWarehouse(today);
  const left = new Map(levels.map((l) => [`${l.itemId}:${l.warehouseId}`, l.usable]));
  const lines = await db.select({ orderId: salesOrders.id, warehouseId: salesOrders.warehouseId, itemId: salesLines.itemId, qty: salesLines.qty, delivered: salesLines.delivered }).from(salesLines)
    .innerJoin(salesOrders, eq(salesOrders.id, salesLines.orderId)).where(eq(salesOrders.status, "confirmed"))
    .orderBy(asc(salesOrders.dueDate), asc(salesOrders.id));
  const result = new Map<number, { ready: number; needed: number; delivered: number }>();
  for (const l of lines) {
    const key = `${l.itemId}:${l.warehouseId}`;
    const open = l.qty - l.delivered;
    const take = Math.min(open, left.get(key) ?? 0);
    left.set(key, (left.get(key) ?? 0) - take);
    const r = result.get(l.orderId) ?? { ready: 0, needed: 0, delivered: 0 };
    result.set(l.orderId, { ready: r.ready + take, needed: r.needed + open, delivered: r.delivered + l.delivered });
  }
  return result;
}

/** Stock per item and warehouse. Expired batches are on the shelf but not usable. */
export async function stockByWarehouse(today: string) {
  const { rows } = await getDb().execute<{ itemId: number; warehouseId: number; qty: number; usable: number }>(sql`
    select l.item_id as "itemId", s.warehouse_id as "warehouseId", sum(s.qty) as qty,
      coalesce(sum(s.qty) filter (where l.expires_on is null or l.expires_on >= ${today}), 0) as usable
    from stock_levels s join lots l on l.id = s.lot_id group by 1, 2`);
  return rows;
}

export type BatchLink = { lotId: number; no: string; item: string; uom: string; qty: number; docNo: string };
/** The batches consumed by the job that made this one, and the batches and deliveries it went into. */
export async function traceLot(lotId: number, docNo: string) {
  const db = getDb();
  const [from, into, out] = await Promise.all([
    db.execute<BatchLink>(sql`select l.id as "lotId", l.no, i.name as item, i.uom, -sum(m.qty) as qty, m.doc_no as "docNo" from stock_moves m join lots l on l.id = m.lot_id join items i on i.id = l.item_id
      where m.doc_no = ${docNo} and m.doc_no like 'WO-%' and m.qty < 0 group by l.id, i.id, m.doc_no order by i.name`),
    db.execute<BatchLink>(sql`select l.id as "lotId", l.no, i.name as item, i.uom, -sum(m.qty) as qty, m.doc_no as "docNo" from stock_moves m join lots l on l.doc_no = m.doc_no join items i on i.id = l.item_id
      where m.lot_id = ${lotId} and m.qty < 0 and m.doc_no like 'WO-%' group by l.id, i.id, m.doc_no order by l.id`),
    db.execute<{ no: string; orderId: number; orderNo: string; customer: string; qty: number }>(sql`select d.no, o.id as "orderId", o.no as "orderNo", p.name as customer, -sum(m.qty) as qty
      from stock_moves m join deliveries d on d.no = m.doc_no join sales_orders o on o.id = d.order_id join parties p on p.id = o.customer_id where m.lot_id = ${lotId} group by d.id, o.id, p.id order by d.id`),
  ]);
  return { from: from.rows, into: into.rows, out: out.rows };
}

export async function waiting(today: string) {
  const { rows } = await getDb().execute<Record<"drafts" | "unplanned" | "approvals" | "arriving" | "toStart" | "running" | "overdue" | "bills" | "leave" | "low" | "risky" | "expiring", number>>(sql`
    select (select count(*) from sales_orders where status = 'draft') as drafts,
      (select count(*) from sales_orders where status = 'confirmed' and planned_at is null) as unplanned,
      (select count(*) from purchase_orders where status = 'draft') as approvals,
      (select count(*) from purchase_orders where status = 'approved') as arriving,
      (select count(*) from work_orders where status = 'planned') as "toStart",
      (select count(*) from work_orders where status = 'released') as running,
      (select count(*) from invoices where kind = 'receivable' and paid + credited < total and due_date < ${today}) as overdue,
      (select count(*) from invoices where kind = 'payable' and paid + credited < total) as bills,
      (select count(*) from leave_requests where status = 'pending') as leave,
      (select count(*) from items where active and qty_on_hand < reorder_level) as low,
      (select count(*) from sales_orders where status = 'confirmed' and ready_on > due_date) as risky,
      (select count(distinct l.id) from lots l join stock_levels s on s.lot_id = l.id and s.qty > 0 where l.expires_on < ${today}::date + 30) as expiring`);
  return rows[0]!;
}

export type Hit = { kind: "sales" | "purchase" | "work" | "money" | "stock" | "contact"; title: string; detail: string; href: string };

export async function findDocuments(user: User, text: string): Promise<Hit[]> {
  if (text.length < 2) return [];
  const db = getDb();
  const like = `%${text.replace(/[\\%_]/g, "\\$&")}%`;
  const [stock, sales, buys, jobs, bills, contacts] = await Promise.all([
    db.select().from(items).where(or(ilike(items.name, like), ilike(items.sku, like))).orderBy(asc(items.name)).limit(5),
    db.select({ id: salesOrders.id, no: salesOrders.no, party: parties.name }).from(salesOrders).innerJoin(parties, eq(parties.id, salesOrders.customerId))
      .where(or(ilike(salesOrders.no, like), ilike(parties.name, like))).orderBy(desc(salesOrders.id)).limit(5),
    db.select({ id: purchaseOrders.id, no: purchaseOrders.no, party: parties.name }).from(purchaseOrders).innerJoin(parties, eq(parties.id, purchaseOrders.supplierId))
      .where(or(ilike(purchaseOrders.no, like), ilike(parties.name, like))).orderBy(desc(purchaseOrders.id)).limit(5),
    db.select({ id: workOrders.id, no: workOrders.no, name: items.name }).from(workOrders).innerJoin(items, eq(items.id, workOrders.productId))
      .where(ilike(workOrders.no, like)).orderBy(desc(workOrders.id)).limit(5),
    can(user, "money.read") ? db.select({ i: invoices, party: parties.name }).from(invoices).innerJoin(parties, eq(parties.id, invoices.partyId))
      .where(ilike(invoices.no, like)).orderBy(desc(invoices.id)).limit(5) : [],
    db.select().from(parties).where(ilike(parties.name, like)).orderBy(asc(parties.name)).limit(5),
  ]);
  return [
    ...contacts.map((r) => ({ kind: "contact" as const, title: r.name, detail: r.city, href: `/contacts/${r.id}` })),
    ...sales.map((r) => ({ kind: "sales" as const, title: r.no, detail: r.party, href: `/sales/${r.id}` })),
    ...jobs.map((r) => ({ kind: "work" as const, title: r.no, detail: r.name, href: `/production/${r.id}` })),
    ...buys.map((r) => ({ kind: "purchase" as const, title: r.no, detail: r.party, href: `/purchasing/${r.id}` })),
    ...bills.map(({ i, party }) => ({ kind: "money" as const, title: i.no, detail: party, href: i.salesOrderId ? `/sales/${i.salesOrderId}` : `/purchasing/${i.purchaseOrderId}` })),
    ...stock.map((r) => ({ kind: "stock" as const, title: r.name, detail: r.sku, href: `/stock/${r.id}` })),
  ];
}

export type Week = { start: string; sales: number; cost: number };

/** Sales and the cost of what was sold for each of the last weeks, straight from the ledger. */
export async function weeklySales(today: string, weeks = 10): Promise<Week[]> {
  const { rows } = await getDb().execute<Week>(sql`
    select to_char(w.start, 'YYYY-MM-DD') as start,
      coalesce(sum(l.credit - l.debit) filter (where l.account_code in ('4000', '4100')), 0) as sales,
      coalesce(sum(l.debit - l.credit) filter (where l.account_code = '5000'), 0) as cost
    from (select ${today}::date - 7 * n - 6 as start from generate_series(0, ${weeks - 1}::int) n) w
    left join journal_entries e on (e.posted_at at time zone 'Asia/Dhaka')::date between w.start and w.start + 6
    left join journal_lines l on l.entry_id = e.id and l.account_code in ('4000', '4100', '5000')
    group by w.start order by w.start`);
  return rows;
}

export async function salesBetween(from: string, to: string) {
  const { rows } = await getDb().execute<{ total: number }>(sql`
    select coalesce(sum(l.credit - l.debit), 0) as total from journal_lines l join journal_entries e on e.id = l.entry_id
    where l.account_code in ('4000', '4100') and (e.posted_at at time zone 'Asia/Dhaka')::date between ${from}::date and ${to}::date`);
  return rows[0]!.total;
}

export async function latestActivity(limit: number) {
  return getDb().select({ id: auditLog.id, action: auditLog.action, params: auditLog.params, docNo: auditLog.docNo, name: users.name, at: auditLog.createdAt })
    .from(auditLog).innerJoin(users, eq(users.id, auditLog.userId)).orderBy(desc(auditLog.id)).limit(limit);
}

/** What is still open with each contact, in taka. */
export async function openBalances() {
  const rows = await getDb().select({ id: invoices.partyId, open: sql<number>`sum(${invoices.baseTotal} - ${invoices.baseSettled})` }).from(invoices).groupBy(invoices.partyId);
  return new Map(rows.map((r) => [r.id, r.open]));
}
