import { desc, eq, inArray } from "drizzle-orm";
import { Download } from "lucide-react";
import { Fragment } from "react";
import { Crumbs, Head, Status } from "@/components/ui";
import { accounts, getDb, journalEntries, journalLines } from "@/db";
import { showTime, taka } from "@/lib/format";
import { allow } from "@/lib/session";
import { balances, reconcile, type Balance } from "@/services/money";

export const metadata = { title: "The books" };

function Statement({ title, rows, total, amount }: { title: string; rows: { name: string; net: number }[]; total: string; amount: number }) {
  return (
    <section><h2>{title}</h2><table><tbody>{rows.map((r) => <tr key={r.name}><td>{r.name}</td><td className="num">{taka(r.net)}</td></tr>)}</tbody>
      <tfoot><tr><td>{total}</td><td className="num">{taka(amount)}</td></tr></tfoot></table></section>
  );
}

export default async function Ledger() {
  await allow("money.read");
  const db = getDb();
  const [all, checks, entries] = await Promise.all([balances(), reconcile(), db.select().from(journalEntries).orderBy(desc(journalEntries.id)).limit(12)]);
  const lines = entries.length ? await db.select({ l: journalLines, name: accounts.name }).from(journalLines).innerJoin(accounts, eq(accounts.code, journalLines.accountCode))
    .where(inArray(journalLines.entryId, entries.map((e) => e.id))).orderBy(journalLines.id) : [];
  const of = (...types: Balance["type"][]) => all.filter((b) => types.includes(b.type));
  const sum = (rows: { net: number }[]) => rows.reduce((s, r) => s + r.net, 0);
  const profit = sum(of("income")) - sum(of("expense"));
  const claims = [...of("liability", "equity"), { name: "Profit so far", net: profit }];
  const bad = checks.filter((c) => !c.ok).length;
  return (
    <>
      <Crumbs href="/money" label="Money" here="The books" />
      <Head title="The books" action={<a className="btn quiet" href="/api/export/journal"><Download size={16} aria-hidden />Download journal (CSV)</a>} />
      <section>
        <h2>{bad === 0 ? "Every check agrees" : `${bad} of ${checks.length} checks disagree`}</h2>
        <div className="scroll"><table><tbody>{checks.map((c) => <tr key={c.name}><td>{c.name}</td><td className="num">{taka(c.ledger)}</td><td className="num"><Status value={c.ok ? "ok" : "overdue"} as={c.ok ? "Agrees" : `Off by ${taka(c.ledger - c.source)}`} /></td></tr>)}</tbody></table></div>
      </section>
      <div className="cols" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 22rem), 1fr))" }}>
        <Statement title="Profit and loss" total="Profit so far" amount={profit} rows={[...of("income"), ...of("expense").map((e) => ({ ...e, net: -e.net }))]} />
        <div><Statement title="What the business has" total="Total" amount={sum(of("asset"))} rows={of("asset")} /><Statement title="Where it came from" total="Total" amount={sum(claims)} rows={claims} /></div>
      </div>
      <section><h2>Latest journal entries</h2><div className="scroll"><table>
        <thead><tr><th>Entry</th><th>Account</th><th className="num">Debit</th><th className="num">Credit</th></tr></thead>
        <tbody>{entries.map((e) => {
          const mine = lines.filter((x) => x.l.entryId === e.id);
          return <Fragment key={e.id}>{mine.map(({ l, name }, n) => (
            <tr key={l.id}>{n === 0 && <td rowSpan={mine.length}>{e.memo}<small>{e.no} for {e.docNo}, {showTime(e.postedAt)}</small></td>}<td>{name}</td><td className="num">{l.debit ? taka(l.debit) : ""}</td><td className="num">{l.credit ? taka(l.credit) : ""}</td></tr>
          ))}</Fragment>;
        })}</tbody>
      </table></div></section>
    </>
  );
}
