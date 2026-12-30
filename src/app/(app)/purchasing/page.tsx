import { and, desc, eq, ilike, or, sql } from "drizzle-orm";
import { Plus } from "lucide-react";
import Link from "next/link";
import { Empty, Filters, Head, Slip, Status, like, readFilters } from "@/components/ui";
import { getDb, parties, purchaseOrders, salesOrders } from "@/db";
import { isoDate } from "@/lib/format";
import { k } from "@/lib/i18n";
import { can } from "@/lib/permissions";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { currentUser } from "@/lib/session";

export const generateMetadata = pageTitle("Purchasing");
const TABS: [string, string][] = [["draft", k("Needs approval")], ["approved", k("Approved")], ["received", k("Received")], ["cancelled", k("Cancelled")]];

export default async function Purchasing({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await currentUser();
  const { t, date, cash } = await getI18n();
  const today = isoDate(new Date());
  const { q, status } = await readFilters(searchParams, TABS.map(([v]) => v));
  const rows = await getDb().select({ p: purchaseOrders, supplier: parties.name, so: salesOrders.no, soId: salesOrders.id, got: sql<number>`(select sum(received) from purchase_lines where order_id = ${purchaseOrders.id})` }).from(purchaseOrders)
    .innerJoin(parties, eq(parties.id, purchaseOrders.supplierId)).leftJoin(salesOrders, eq(salesOrders.id, purchaseOrders.salesOrderId))
    .where(and(status ? eq(purchaseOrders.status, status as typeof purchaseOrders.$inferSelect.status) : undefined, q ? or(ilike(purchaseOrders.no, like(q)), ilike(parties.name, like(q))) : undefined))
    .orderBy(sql`array_position(array['draft','approved','received','cancelled'], ${purchaseOrders.status}::text)`, desc(purchaseOrders.id)).limit(100);
  return (
    <>
      <Head title={t("Purchase orders")} action={can(user, "purchasing.write") && <Link className="btn" href="/purchasing/new"><Plus size={16} aria-hidden />{t("New purchase order")}</Link>}>{t("Whoever creates an order cannot approve it.")}</Head>
      <section>
        <Filters base="/purchasing" q={q} status={status} tabs={TABS} hint={t("Search order or supplier")} />
        {rows.length === 0 ? <Empty>{t("Nothing matches. Clear the search or choose another status.")}</Empty> : <div className="scroll framed"><table>
        <thead><tr><th>{t("Order")}</th><th>{t("Supplier")}</th><th>{t("For")}</th><th>{t("Expected")}</th><th>{t("Status")}</th><th className="num">{t("Total")}</th></tr></thead>
        <tbody>{rows.map(({ p, supplier, so, soId, got }) => (
          <tr key={p.id}><td><Slip kind="purchase" no={p.no} href={`/purchasing/${p.id}`} /></td><td>{supplier}</td><td>{so ? <Slip kind="sales" no={so} href={`/sales/${soId}`} /> : <span className="muted">{t("Stock")}</span>}</td>
            <td className={`date ${p.status === "approved" && p.expectedOn < today ? "alert" : ""}`}>{date(p.expectedOn)}</td><td><Status value={p.status === "draft" ? "pending" : p.status === "approved" && got > 0 ? "partlyReceived" : p.status} as={p.status === "draft" ? t("Needs approval") : undefined} /></td><td className="num">{cash(p.total, p.currency)}</td></tr>
        ))}</tbody>
      </table></div>}
      </section>
    </>
  );
}
