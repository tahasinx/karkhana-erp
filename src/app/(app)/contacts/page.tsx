import { and, asc, desc, eq, ilike, or } from "drizzle-orm";
import { Plus } from "lucide-react";
import Link from "next/link";
import { Empty, Filters, Head, Status, like, readFilters } from "@/components/ui";
import { getDb, parties } from "@/db";
import { k } from "@/lib/i18n";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { can } from "@/lib/permissions";
import { currentUser } from "@/lib/session";
import { openBalances } from "@/services/queries";

export const generateMetadata = pageTitle("Contacts");
const TABS: [string, string][] = [["customer", k("Customers")], ["supplier", k("Suppliers")]];

export default async function Contacts({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await currentUser();
  const { t, cash } = await getI18n();
  const { q, status } = await readFilters(searchParams, TABS.map(([v]) => v));
  const money = can(user, "money.read");
  const balances = await openBalances();
  const rows = await getDb().select().from(parties)
    .where(and(status ? eq(parties.kind, status as "customer" | "supplier") : undefined, q ? or(ilike(parties.name, like(q)), ilike(parties.city, like(q)), ilike(parties.phone, like(q))) : undefined))
    .orderBy(desc(parties.active), asc(parties.name)).limit(200);
  const add = can(user, "customers.write") || can(user, "suppliers.write");
  return (
    <>
      <Head title={t("Contacts")} action={add && <Link className="btn" href="/contacts/new"><Plus size={16} aria-hidden />{t("New contact")}</Link>}>{t("Everyone you sell to and buy from.")}</Head>
      <section>
        <Filters base="/contacts" q={q} status={status} tabs={TABS} hint={t("Search name, city or phone")} />
        {rows.length === 0 ? <Empty>{t("Nothing matches. Clear the search or choose another status.")}</Empty> : (
          <div className="scroll framed"><table>
            <thead><tr><th>{t("Name")}</th><th>{t("Type")}</th><th>{t("Phone")}</th><th>{t("Currency")}</th><th>{t("Status")}</th>{money && <th className="num">{t("Still open")}</th>}</tr></thead>
            <tbody>{rows.map((p) => (
              <tr key={p.id} className={p.active ? undefined : "archived"}><td><Link href={`/contacts/${p.id}`}>{p.name}</Link><small>{p.city}</small></td><td>{t(p.kind === "customer" ? "Customer" : "Supplier")}</td><td className="date">{p.phone}</td><td>{p.currency}</td>
                <td><Status value={p.active ? "active" : "archived"} /></td>{money && <td className="num">{cash(balances.get(p.id) ?? 0)}</td>}</tr>
            ))}</tbody>
          </table></div>
        )}
      </section>
    </>
  );
}
