import { asc, desc, eq, sql } from "drizzle-orm";
import { auditLog, getDb, items, salesLines, salesOrders, users } from "@/db";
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
