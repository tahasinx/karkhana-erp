import { and, asc, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { Plus } from "lucide-react";
import { createWork } from "@/app/actions";
import { ActionForm } from "@/components/forms";
import { Empty, Filters, Head, Slip, Status, like, readFilters } from "@/components/ui";
import { bomLines, getDb, items, salesOrders, workOrders } from "@/db";
import { k } from "@/lib/i18n";
import { can } from "@/lib/permissions";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { currentUser } from "@/lib/session";

export const generateMetadata = pageTitle("Production");
const TABS: [string, string][] = [["planned", k("Planned")], ["released", k("In progress")], ["completed", k("Finished")], ["cancelled", k("Cancelled")]];

export default async function Production({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await currentUser();
  const { t, n, date } = await getI18n();
  const { q, status } = await readFilters(searchParams, TABS.map(([v]) => v));
  const db = getDb();
  const rows = await db.select({ w: workOrders, name: items.name, so: salesOrders.no, soId: salesOrders.id }).from(workOrders)
    .innerJoin(items, eq(items.id, workOrders.productId)).leftJoin(salesOrders, eq(salesOrders.id, workOrders.salesOrderId))
    .where(and(status ? eq(workOrders.status, status as typeof workOrders.$inferSelect.status) : undefined, q ? or(ilike(workOrders.no, like(q)), ilike(items.name, like(q))) : undefined))
    .orderBy(sql`array_position(array['released','planned','completed','cancelled'], ${workOrders.status}::text)`, desc(workOrders.id)).limit(100);
  const makeable = await db.select().from(items).where(and(eq(items.active, true), inArray(items.id, db.select({ id: bomLines.productId }).from(bomLines)))).orderBy(asc(items.name));
  return (
    <>
      <Head title={t("Work orders")}>{t("Starting a job takes its materials out of stock. Finishing it puts the product in.")}</Head>
      {can(user, "production.write") && (
        <section><details><summary><Plus size={16} aria-hidden />{t("New work order")}</summary>
          <ActionForm action={createWork} label={t("Create work order")} className="row">
            <label className="field"><span>{t("Make")}</span><select name="product" required defaultValue=""><option value="" disabled>{t("Choose")}</option>{makeable.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
            <label className="field"><span>{t("Quantity")}</span><input name="qty" inputMode="numeric" defaultValue="10" required /></label>
          </ActionForm>
        </details></section>
      )}
      <section>
        <Filters base="/production" q={q} status={status} tabs={TABS} hint={t("Search job or product")} />
        {rows.length === 0 ? <Empty>{t("Nothing matches. Clear the search or choose another status.")}</Empty> : <div className="scroll framed"><table>
        <thead><tr><th>{t("Work order")}</th><th>{t("Make")}</th><th className="num">{t("Quantity")}</th><th>{t("For")}</th><th>{t("Status")}</th><th className="num">{t("Due")}</th></tr></thead>
        <tbody>{rows.map(({ w, name, so, soId }) => (
          <tr key={w.id}><td><Slip kind="work" no={w.no} href={`/production/${w.id}`} /></td><td>{name}</td><td className="num">{n(w.qty)}</td>
            <td>{so ? <Slip kind="sales" no={so} href={`/sales/${soId}`} /> : <span className="muted">{t("Stock")}</span>}</td><td><Status value={w.status} /></td><td className="num">{date(w.dueOn)}</td></tr>
        ))}</tbody>
      </table></div>}
      </section>
    </>
  );
}
