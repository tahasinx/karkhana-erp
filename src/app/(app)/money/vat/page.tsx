import { desc } from "drizzle-orm";
import { settleVat } from "@/app/actions";
import { ActionForm } from "@/components/forms";
import { Crumbs, Empty, Head, Status } from "@/components/ui";
import { getDb, vatReturns } from "@/db";
import { isoDate } from "@/lib/format";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { can } from "@/lib/permissions";
import { allow } from "@/lib/session";
import { vatMonths } from "@/services/money";

export const generateMetadata = pageTitle("VAT");

export default async function Vat() {
  const user = await allow("money.read");
  const { t, cash, month, date } = await getI18n();
  const [months, done] = await Promise.all([vatMonths(), getDb().select().from(vatReturns).orderBy(desc(vatReturns.month))]);
  const settled = done[0]?.month ?? "";
  const next = months.map((m) => m.month).filter((m) => m > settled && m < isoDate(new Date()).slice(0, 7))[0];
  return (
    <>
      <Crumbs href="/money" label={t("Money")} here={t("VAT")} />
      <Head title={t("VAT")}>{t("VAT charged to customers, less VAT paid to suppliers, is what the business owes. Any excess carries over to the next month.")}</Head>
      <section><h2>{t("By month")}</h2>
        {months.length === 0 ? <Empty>{t("No VAT has been booked yet.")}</Empty> : (
          <div className="scroll framed"><table><thead><tr><th>{t("Month")}</th><th className="num">{t("Charged on sales")}</th><th className="num">{t("Paid on purchases")}</th><th className="num">{t("Difference")}</th><th>{t("Status")}</th></tr></thead>
            <tbody>{months.map((m) => <tr key={m.month}><td>{month(m.month)}</td><td className="num">{cash(m.output)}</td><td className="num">{cash(m.input)}</td><td className="num">{cash(m.output - m.input)}</td><td><Status value={m.month <= settled ? "paid" : "open"} as={t(m.month <= settled ? "Settled" : "Open")} /></td></tr>)}</tbody></table></div>
        )}
        {can(user, "money.write") && next && <div style={{ marginTop: "1rem" }}><ActionForm action={settleVat} label={t("Settle VAT up to {month}", { month: { month: next } })}><input type="hidden" name="month" value={next} /></ActionForm></div>}
      </section>
      {done.length > 0 && <section><h2>{t("Settlements")}</h2><div className="scroll"><table><thead><tr><th>{t("Number")}</th><th>{t("Up to")}</th><th>{t("Date")}</th><th className="num">{t("Charged on sales")}</th><th className="num">{t("Deducted")}</th><th className="num">{t("Paid")}</th></tr></thead>
        <tbody>{done.map((v) => <tr key={v.id}><td>{v.no}</td><td>{month(v.month)}</td><td className="date">{date(v.createdAt)}</td><td className="num">{cash(v.output)}</td><td className="num">{cash(v.input)}</td><td className="num">{cash(v.paid)}</td></tr>)}</tbody></table></div></section>}
    </>
  );
}
