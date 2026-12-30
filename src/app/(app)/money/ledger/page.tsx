import { desc, eq, inArray } from "drizzle-orm";
import { Download } from "lucide-react";
import { Fragment } from "react";
import { Crumbs, Head, Status } from "@/components/ui";
import { accounts, getDb, journalEntries, journalLines } from "@/db";
import { k } from "@/lib/i18n";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { allow } from "@/lib/session";
import { balances, reconcile, type Balance } from "@/services/money";

export const generateMetadata = pageTitle("The books");

async function Statement({ title, rows, total, amount }: { title: string; rows: { name: string; net: number }[]; total: string; amount: number }) {
  const { t, cash } = await getI18n();
  return (
    <section><h2>{title}</h2><table><tbody>{rows.map((r) => <tr key={r.name}><td>{t(r.name)}</td><td className="num">{cash(r.net)}</td></tr>)}</tbody>
      <tfoot><tr><td>{total}</td><td className="num">{cash(amount)}</td></tr></tfoot></table></section>
  );
}

export default async function Ledger() {
  await allow("money.read");
  const { t, n, cash, time } = await getI18n();
  const db = getDb();
  const [all, checks, entries] = await Promise.all([balances(), reconcile(), db.select().from(journalEntries).orderBy(desc(journalEntries.id)).limit(12)]);
  const lines = entries.length ? await db.select({ l: journalLines, name: accounts.name }).from(journalLines).innerJoin(accounts, eq(accounts.code, journalLines.accountCode))
    .where(inArray(journalLines.entryId, entries.map((e) => e.id))).orderBy(journalLines.id) : [];
  const of = (...types: Balance["type"][]) => all.filter((b) => types.includes(b.type));
  const sum = (rows: { net: number }[]) => rows.reduce((s, r) => s + r.net, 0);
  const profit = sum(of("income")) - sum(of("expense"));
  const claims = [...of("liability", "equity"), { name: k("Profit so far"), net: profit }];
  const bad = checks.filter((c) => !c.ok).length;
  return (
    <>
      <Crumbs href="/money" label={t("Money")} here={t("The books")} />
      <Head title={t("The books")} action={<a className="btn quiet" href="/api/export/journal"><Download size={16} aria-hidden />{t("Download journal (CSV)")}</a>} />
      <section>
        <h2>{bad === 0 ? t("Every check agrees") : t("{n} of {all} checks disagree", { n: bad, all: checks.length })}</h2>
        <div className="scroll"><table><tbody>{checks.map((c) => <tr key={c.name}><td>{t(c.name)}</td><td className="num">{c.units ? n(c.ledger) : cash(c.ledger)}</td><td className="num"><Status value={c.ok ? "ok" : "overdue"} as={c.ok ? t("Agrees") : t("Off by {amount}", { amount: c.units ? n(c.ledger - c.source) : cash(c.ledger - c.source) })} /></td></tr>)}</tbody></table></div>
      </section>
      <div className="cols" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 22rem), 1fr))" }}>
        <Statement title={t("Profit and loss")} total={t("Profit so far")} amount={profit} rows={[...of("income"), ...of("expense").map((e) => ({ ...e, net: -e.net }))]} />
        <div><Statement title={t("What the business has")} total={t("Total")} amount={sum(of("asset"))} rows={of("asset")} /><Statement title={t("Where it came from")} total={t("Total")} amount={sum(claims)} rows={claims} /></div>
      </div>
      <section><h2>{t("Latest journal entries")}</h2><div className="scroll"><table>
        <thead><tr><th>{t("Entry")}</th><th>{t("Account")}</th><th className="num">{t("Debit")}</th><th className="num">{t("Credit")}</th></tr></thead>
        <tbody>{entries.map((e) => {
          const mine = lines.filter((x) => x.l.entryId === e.id);
          return <Fragment key={e.id}>{mine.map(({ l, name }, n) => (
            <tr key={l.id}>{n === 0 && <td rowSpan={mine.length}>{t(e.memo, e.memoParams)}<small>{e.no}, {e.docNo}, {time(e.postedAt)}</small></td>}<td>{t(name)}</td><td className="num">{l.debit ? cash(l.debit) : ""}</td><td className="num">{l.credit ? cash(l.credit) : ""}</td></tr>
          ))}</Fragment>;
        })}</tbody>
      </table></div></section>
    </>
  );
}
