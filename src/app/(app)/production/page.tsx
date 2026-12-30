import { and, asc, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { Plus } from "lucide-react";
import { createWork } from "@/app/actions";
import { ActionForm } from "@/components/forms";
import { Empty, Filters, Head, Slip, Status, like, readFilters } from "@/components/ui";
import { bomLines, getDb, items, salesOrders, workOrders } from "@/db";
import { count, showDate } from "@/lib/format";
import { can } from "@/lib/permissions";
import { currentUser } from "@/lib/session";

export const metadata = { title: "Production" };
const TABS: [string, string][] = [["planned", "Planned"], ["released", "In progress"], ["completed", "Finished"], ["cancelled", "Cancelled"]];

export default async function Production({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await currentUser();
  const { q, status } = await readFilters(searchParams, TABS.map(([v]) => v));
  const db = getDb();
  const rows = await db.select({ w: workOrders, name: items.name, so: salesOrders.no, soId: salesOrders.id }).from(workOrders)
    .innerJoin(items, eq(items.id, workOrders.productId)).leftJoin(salesOrders, eq(salesOrders.id, workOrders.salesOrderId))
    .where(and(status ? eq(workOrders.status, status as typeof workOrders.$inferSelect.status) : undefined, q ? or(ilike(workOrders.no, like(q)), ilike(items.name, like(q))) : undefined))
    .orderBy(sql`array_position(array['released','planned','completed','cancelled'], ${workOrders.status}::text)`, desc(workOrders.id)).limit(100);
  const makeable = await db.select().from(items).where(inArray(items.id, db.select({ id: bomLines.productId }).from(bomLines))).orderBy(asc(items.name));
  return (
    <>
      <Head title="Work orders">Starting a job takes its materials out of stock. Finishing it puts the product in.</Head>
      {can(user, "production.write") && (
        <section><details><summary><Plus size={16} aria-hidden />New work order</summary>
          <ActionForm action={createWork} label="Create work order" className="row">
            <label className="field"><span>Make</span><select name="product" required defaultValue=""><option value="" disabled>Choose</option>{makeable.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
            <label className="field"><span>Quantity</span><input name="qty" inputMode="numeric" defaultValue="10" required /></label>
          </ActionForm>
        </details></section>
      )}
      <section>
        <Filters base="/production" q={q} status={status} tabs={TABS} hint="Search job or product" />
        {rows.length === 0 ? <Empty>No orders match. Clear the search or choose another status.</Empty> : <div className="scroll framed"><table>
        <thead><tr><th>Work order</th><th>Make</th><th className="num">Quantity</th><th>For</th><th>Status</th><th className="num">Created</th></tr></thead>
        <tbody>{rows.map(({ w, name, so, soId }) => (
          <tr key={w.id}><td><Slip kind="work" no={w.no} href={`/production/${w.id}`} /></td><td>{name}</td><td className="num">{count(w.qty)}</td>
            <td>{so ? <Slip kind="sales" no={so} href={`/sales/${soId}`} /> : <span className="muted">Stock</span>}</td><td><Status value={w.status} /></td><td className="num">{showDate(w.createdAt)}</td></tr>
        ))}</tbody>
      </table></div>}
      </section>
    </>
  );
}
