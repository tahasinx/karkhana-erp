import { and, desc, eq, ilike, or, sql } from "drizzle-orm";
import { Plus } from "lucide-react";
import Link from "next/link";
import { Empty, Filters, Head, Slip, Status, like, readFilters } from "@/components/ui";
import { getDb, parties, salesOrders } from "@/db";
import { k } from "@/lib/i18n";
import { can } from "@/lib/permissions";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { currentUser } from "@/lib/session";

export const generateMetadata = pageTitle("Sales");
const TABS: [string, string][] = [["draft", k("Draft")], ["confirmed", k("Confirmed")], ["delivered", k("Delivered")], ["cancelled", k("Cancelled")]];

export default async function Sales({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await currentUser();
  const { t, date, cash } = await getI18n();
  const { q, status } = await readFilters(searchParams, TABS.map(([v]) => v));
  const rows = await getDb().select({ o: salesOrders, customer: parties.name, city: parties.city, shipped: sql<number>`(select sum(delivered) from sales_lines where order_id = ${salesOrders.id})` }).from(salesOrders)
    .innerJoin(parties, eq(parties.id, salesOrders.customerId)).where(and(status ? eq(salesOrders.status, status as typeof salesOrders.$inferSelect.status) : undefined, q ? or(ilike(salesOrders.no, like(q)), ilike(parties.name, like(q))) : undefined))
    .orderBy(desc(salesOrders.id)).limit(100);
  return (
    <>
      <Head title={t("Sales orders")} action={can(user, "sales.write") && <Link className="btn" href="/sales/new"><Plus size={16} aria-hidden />{t("New sales order")}</Link>}>{t("From the first draft to the delivered goods.")}</Head>
      <section>
        <Filters base="/sales" q={q} status={status} tabs={TABS} hint={t("Search order or customer")} />
        {rows.length === 0 ? <Empty>{t("Nothing matches. Clear the search or choose another status.")}</Empty> : <div className="scroll framed"><table>
        <thead><tr><th>{t("Order")}</th><th>{t("Customer")}</th><th>{t("Promised")}</th><th>{t("Status")}</th><th className="num">{t("Total")}</th></tr></thead>
        <tbody>{rows.map(({ o, customer, city, shipped }) => (
          <tr key={o.id}><td><Slip kind="sales" no={o.no} href={`/sales/${o.id}`} /></td><td>{customer}<small>{city}</small></td><td className="date">{date(o.dueDate)}</td>
            <td><Status value={o.status === "confirmed" && shipped > 0 ? "partly" : o.status} as={o.status === "confirmed" && !o.plannedAt && !shipped ? t("Confirmed, not planned") : undefined} /></td><td className="num">{cash(o.total, o.currency)}</td></tr>
        ))}</tbody>
      </table></div>}
      </section>
    </>
  );
}
