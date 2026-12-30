import { asc, desc, eq, ilike, or, sql } from "drizzle-orm";
import { auditLog, getDb, invoices, items, parties, purchaseOrders, salesLines, salesOrders, users, workOrders } from "@/db";
import { can, type User } from "@/lib/permissions";
import { showTime } from "@/lib/format";

export async function historyOf(docNo: string) {
  const rows = await getDb().select({ id: auditLog.id, action: auditLog.action, name: users.name, at: auditLog.createdAt })
    .from(auditLog).innerJoin(users, eq(users.id, auditLog.userId)).where(eq(auditLog.docNo, docNo)).orderBy(desc(auditLog.id));
  return rows.map((r) => ({ ...r, when: showTime(r.at) }));
}

/** Shares finished stock out to confirmed orders, earliest promise first. */
export async function readiness() {
  const db = getDb();
  const left = new Map((await db.select({ id: items.id, qty: items.qtyOnHand }).from(items)).map((i) => [i.id, i.qty]));
  const lines = await db.select({ orderId: salesOrders.id, itemId: salesLines.itemId, qty: salesLines.qty }).from(salesLines)
    .innerJoin(salesOrders, eq(salesOrders.id, salesLines.orderId)).where(eq(salesOrders.status, "confirmed"))
    .orderBy(asc(salesOrders.dueDate), asc(salesOrders.id));
  const result = new Map<number, { ready: number; needed: number }>();
  for (const l of lines) {
    const take = Math.min(l.qty, left.get(l.itemId) ?? 0);
    left.set(l.itemId, (left.get(l.itemId) ?? 0) - take);
    const r = result.get(l.orderId) ?? { ready: 0, needed: 0 };
    result.set(l.orderId, { ready: r.ready + take, needed: r.needed + l.qty });
  }
  return result;
}

export async function waiting(today: string) {
  const { rows } = await getDb().execute<Record<"drafts" | "unplanned" | "approvals" | "arriving" | "toStart" | "running" | "overdue" | "bills" | "leave" | "low", number>>(sql`
    select (select count(*) from sales_orders where status = 'draft') as drafts,
      (select count(*) from sales_orders where status = 'confirmed' and planned_at is null) as unplanned,
      (select count(*) from purchase_orders where status = 'draft') as approvals,
      (select count(*) from purchase_orders where status = 'approved') as arriving,
      (select count(*) from work_orders where status = 'planned') as "toStart",
      (select count(*) from work_orders where status = 'released') as running,
      (select count(*) from invoices where kind = 'receivable' and paid < total and due_date < ${today}) as overdue,
      (select count(*) from invoices where kind = 'payable' and paid < total) as bills,
      (select count(*) from leave_requests where status = 'pending') as leave,
      (select count(*) from items where qty_on_hand < reorder_level) as low`);
  return rows[0]!;
}

export type Hit = { kind: "sales" | "purchase" | "work" | "money" | "stock"; title: string; detail: string; href: string };

export async function findDocuments(user: User, text: string): Promise<Hit[]> {
  if (text.length < 2) return [];
  const db = getDb();
  const like = `%${text.replace(/[\\%_]/g, "\\$&")}%`;
  const [stock, sales, buys, jobs, bills] = await Promise.all([
    db.select().from(items).where(or(ilike(items.name, like), ilike(items.sku, like))).orderBy(asc(items.name)).limit(5),
    db.select({ id: salesOrders.id, no: salesOrders.no, party: parties.name }).from(salesOrders).innerJoin(parties, eq(parties.id, salesOrders.customerId))
      .where(or(ilike(salesOrders.no, like), ilike(parties.name, like))).orderBy(desc(salesOrders.id)).limit(5),
    db.select({ id: purchaseOrders.id, no: purchaseOrders.no, party: parties.name }).from(purchaseOrders).innerJoin(parties, eq(parties.id, purchaseOrders.supplierId))
      .where(or(ilike(purchaseOrders.no, like), ilike(parties.name, like))).orderBy(desc(purchaseOrders.id)).limit(5),
    db.select({ id: workOrders.id, no: workOrders.no, name: items.name }).from(workOrders).innerJoin(items, eq(items.id, workOrders.productId))
      .where(ilike(workOrders.no, like)).orderBy(desc(workOrders.id)).limit(5),
    can(user, "money.read") ? db.select({ i: invoices, party: parties.name }).from(invoices).innerJoin(parties, eq(parties.id, invoices.partyId))
      .where(ilike(invoices.no, like)).orderBy(desc(invoices.id)).limit(5) : [],
  ]);
  return [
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
      coalesce(sum(l.credit - l.debit) filter (where l.account_code = '4000'), 0) as sales,
      coalesce(sum(l.debit - l.credit) filter (where l.account_code = '5000'), 0) as cost
    from (select ${today}::date - 7 * n - 6 as start from generate_series(0, ${weeks - 1}::int) n) w
    left join journal_entries e on (e.posted_at at time zone 'Asia/Dhaka')::date between w.start and w.start + 6
    left join journal_lines l on l.entry_id = e.id and l.account_code in ('4000', '5000')
    group by w.start order by w.start`);
  return rows;
}

export async function salesBetween(from: string, to: string) {
  const { rows } = await getDb().execute<{ total: number }>(sql`
    select coalesce(sum(l.credit - l.debit), 0) as total from journal_lines l join journal_entries e on e.id = l.entry_id
    where l.account_code = '4000' and (e.posted_at at time zone 'Asia/Dhaka')::date between ${from}::date and ${to}::date`);
  return rows[0]!.total;
}

export async function latestActivity(limit: number) {
  return getDb().select({ id: auditLog.id, action: auditLog.action, docNo: auditLog.docNo, name: users.name, at: auditLog.createdAt })
    .from(auditLog).innerJoin(users, eq(users.id, auditLog.userId)).orderBy(desc(auditLog.id)).limit(limit);
}
