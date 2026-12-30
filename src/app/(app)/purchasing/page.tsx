import { desc, eq, sql } from "drizzle-orm";
import Link from "next/link";
import { Head, Slip, Status } from "@/components/ui";
import { getDb, parties, purchaseOrders, salesOrders } from "@/db";
import { showDate, taka } from "@/lib/format";
import { can } from "@/lib/permissions";
import { currentUser } from "@/lib/session";

export const metadata = { title: "Purchasing" };
export default async function Purchasing() {
  const user = await currentUser();
  const rows = await getDb().select({ p: purchaseOrders, supplier: parties.name, so: salesOrders.no, soId: salesOrders.id }).from(purchaseOrders)
    .innerJoin(parties, eq(parties.id, purchaseOrders.supplierId)).leftJoin(salesOrders, eq(salesOrders.id, purchaseOrders.salesOrderId))
    .orderBy(sql`array_position(array['draft','approved','received','cancelled'], ${purchaseOrders.status}::text)`, desc(purchaseOrders.id)).limit(100);
  return (
    <>
      <Head title="Purchase orders" action={can(user, "purchasing.write") && <Link className="btn" href="/purchasing/new">New purchase order</Link>}>Whoever creates an order cannot approve it.</Head>
      <div className="scroll"><table>
        <thead><tr><th>Order</th><th>Supplier</th><th>For</th><th>Created</th><th>Status</th><th className="num">Total</th></tr></thead>
        <tbody>{rows.map(({ p, supplier, so, soId }) => (
          <tr key={p.id}><td><Slip kind="purchase" no={p.no} href={`/purchasing/${p.id}`} /></td><td>{supplier}</td><td>{so ? <Slip kind="sales" no={so} href={`/sales/${soId}`} /> : <span className="muted">Stock</span>}</td>
            <td className="date">{showDate(p.createdAt)}</td><td><Status value={p.status} as={p.status === "draft" ? "Needs approval" : undefined} /></td><td className="num">{taka(p.total)}</td></tr>
        ))}</tbody>
      </table></div>
    </>
  );
}
