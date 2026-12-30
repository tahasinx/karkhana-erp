import { asc, eq, sql } from "drizzle-orm";
import { Coins, Percent, Scale } from "lucide-react";
import Link from "next/link";
import { pay } from "@/app/actions";
import { PayForm } from "@/components/forms";
import { Empty, Head, Slip, Status } from "@/components/ui";
import { getDb, invoices, parties } from "@/db";
import { isoDate } from "@/lib/format";
import { k } from "@/lib/i18n";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { can } from "@/lib/permissions";
import { allow } from "@/lib/session";
import { openOn } from "@/services/money";

export const generateMetadata = pageTitle("Money");
const GROUPS = [
  { kind: "receivable", title: k("Customers owe us"), doc: k("Invoice"), who: k("Customer"), label: k("Record payment") },
  { kind: "payable", title: k("We owe suppliers"), doc: k("Bill"), who: k("Supplier"), label: k("Pay") },
] as const;

export default async function Money() {
  const user = await allow("money.read");
  const { t, cash, date } = await getI18n();
  const today = isoDate(new Date());
  const rows = await getDb().select({ i: invoices, party: parties.name }).from(invoices).innerJoin(parties, eq(parties.id, invoices.partyId))
    .where(sql`${invoices.paid} + ${invoices.credited} < ${invoices.total}`).orderBy(asc(invoices.dueDate), asc(invoices.id));
  return (
    <>
      <Head title={t("Money")} action={<div className="tools">
        <Link className="btn quiet" href="/money/vat"><Percent size={16} aria-hidden />{t("VAT")}</Link>
        <Link className="btn quiet" href="/money/currencies"><Coins size={16} aria-hidden />{t("Currencies")}</Link>
        <Link className="btn quiet" href="/money/ledger"><Scale size={16} aria-hidden />{t("Open the books")}</Link></div>} />
      {GROUPS.map((g) => {
        const list = rows.filter((r) => r.i.kind === g.kind);
        return (
          <section key={g.kind}><div className="card-top"><h2>{t(g.title)}</h2><strong>{cash(list.reduce((s, { i }) => s + i.baseTotal - i.baseSettled, 0))}</strong></div>
            {list.length === 0 ? <Empty>{t("Nothing is open.")}</Empty> : (
              <div className="scroll framed"><table>
                <thead><tr><th>{t(g.doc)}</th><th>{t(g.who)}</th><th>{t("Due")}</th><th>{t("Status")}</th><th className="num">{t("Total")}</th><th className="num">{t("Still open")}</th>{can(user, "money.write") && <th className="num">{t("Payment")}</th>}</tr></thead>
                <tbody>{list.map(({ i, party }) => (
                  <tr key={i.id}><td><Slip kind="money" no={i.no} href={i.salesOrderId ? `/sales/${i.salesOrderId}` : `/purchasing/${i.purchaseOrderId}`} /></td><td>{party}</td>
                    <td className={`date ${i.dueDate < today ? "alert" : ""}`}>{date(i.dueDate)}</td><td><Status value={i.dueDate < today ? "overdue" : "open"} /></td>
                    <td className="num">{cash(i.total, i.currency)}{i.credited > 0 && <small>{t("{amount} credited", { amount: { cash: i.credited, currency: i.currency } })}</small>}</td><td className="num">{cash(openOn(i), i.currency)}</td>
                    {can(user, "money.write") && <td><PayForm action={pay} id={i.id} open={openOn(i)} label={t(g.label)} currency={i.currency} /></td>}</tr>
                ))}</tbody>
              </table></div>
            )}
          </section>
        );
      })}
    </>
  );
}
