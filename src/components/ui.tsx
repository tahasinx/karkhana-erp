import Link from "next/link";
import type { ReactNode } from "react";

export type Kind = "sales" | "purchase" | "work" | "money" | "people" | "stock";

export function Slip({ kind, no, href }: { kind: Kind; no: string; href?: string }) {
  return href ? <Link className={`slip k-${kind}`} href={href}>{no}</Link> : <span className={`slip k-${kind}`}>{no}</span>;
}

export function Head({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <header className="head"><div><h1>{title}</h1>{children && <p>{children}</p>}</div>{action}</header>;
}

const WORDS: Record<string, [string, string]> = {
  draft: ["Draft", "idle"], confirmed: ["Confirmed", ""], delivered: ["Delivered", "good"], cancelled: ["Cancelled", "idle"],
  approved: ["Approved", ""], received: ["Received", "good"], planned: ["Planned", "idle"], released: ["In progress", ""],
  completed: ["Finished", "good"], pending: ["Waiting", ""], rejected: ["Rejected", "idle"], posted: ["Ready to pay", ""], paid: ["Paid", "good"],
};
export function Status({ value, as }: { value: string; as?: string }) {
  const [word, tone] = WORDS[value] ?? [value, ""];
  return <span className={`state ${tone}`}>{as ?? word}</span>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="muted">{children}</p>;
}

export function Chain({ title, links }: { title: string; links: { kind: Kind; no: string; href: string; what: string; status: string }[] }) {
  return (
    <section className="chain-box">
      <h2>{title}</h2>
      {links.length === 0 ? <Empty>Nothing yet. Documents appear here as the work moves on.</Empty> : (
        <ul className="chain">
          {links.map((l) => <li key={l.no}><span><Slip {...l} /></span><span>{l.what}</span><Status value={l.status} /></li>)}
        </ul>
      )}
    </section>
  );
}

export function History({ rows }: { rows: { id: number; action: string; name: string; when: string }[] }) {
  return (
    <section>
      <h2>History</h2>
      <div className="scroll"><table><tbody>
        {rows.map((r) => <tr key={r.id}><td>{r.action}</td><td>{r.name}</td><td className="num muted">{r.when}</td></tr>)}
      </tbody></table></div>
    </section>
  );
}
