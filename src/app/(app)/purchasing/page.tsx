import { and, desc, eq, ilike, or, sql } from "drizzle-orm";
import { Plus } from "lucide-react";
import Link from "next/link";
import { Empty, Filters, Head, Slip, Status, like, readFilters } from "@/components/ui";
import { getDb, parties, purchaseOrders, salesOrders } from "@/db";
import { showDate, taka } from "@/lib/format";
import { can } from "@/lib/permissions";
import { currentUser } from "@/lib/session";

export const metadata = { title: "Purchasing" };
const TABS: [string, string][] = [["draft", "Needs approval"], ["approved", "Approved"], ["received", "Received"], ["cancelled", "Cancelled"]];

export default async function Purchasing({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await currentUser();
  const { q, status } = await readFilters(searchParams, TABS.map(([v]) => v));
  const rows = await getDb().select({ p: purchaseOrders, supplier: parties.name, so: salesOrders.no, soId: salesOrders.id }).from(purchaseOrders)
    .innerJoin(parties, eq(parties.id, purchaseOrders.supplierId)).leftJoin(salesOrders, eq(salesOrders.id, purchaseOrders.salesOrderId))
    .where(and(status ? eq(purchaseOrders.status, status as typeof purchaseOrders.$inferSelect.status) : undefined, q ? or(ilike(purchaseOrders.no, like(q)), ilike(parties.name, like(q))) : undefined))
    .orderBy(sql`array_position(array['draft','approved','received','cancelled'], ${purchaseOrders.status}::text)`, desc(purchaseOrders.id)).limit(100);
  return (
    <>
      <Head title="Purchase orders" action={can(user, "purchasing.write") && <Link className="btn" href="/purchasing/new"><Plus size={16} aria-hidden />New purchase order</Link>}>Whoever creates an order cannot approve it.</Head>
      <section>
        <Filters base="/purchasing" q={q} status={status} tabs={TABS} hint="Search order or supplier" />
        {rows.length === 0 ? <Empty>No orders match. Clear the search or choose another status.</Empty> : <div className="scroll framed"><table>
        <thead><tr><th>Order</th><th>Supplier</th><th>For</th><th>Created</th><th>Status</th><th className="num">Total</th></tr></thead>
        <tbody>{rows.map(({ p, supplier, so, soId }) => (
          <tr key={p.id}><td><Slip kind="purchase" no={p.no} href={`/purchasing/${p.id}`} /></td><td>{supplier}</td><td>{so ? <Slip kind="sales" no={so} href={`/sales/${soId}`} /> : <span className="muted">Stock</span>}</td>
            <td className="date">{showDate(p.createdAt)}</td><td><Status value={p.status === "draft" ? "pending" : p.status} as={p.status === "draft" ? "Needs approval" : undefined} /></td><td className="num">{taka(p.total)}</td></tr>
        ))}</tbody>
      </table></div>}
      </section>
    </>
  );
}
