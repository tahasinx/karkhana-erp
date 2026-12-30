import { Check, ChevronRight, Circle, CircleCheck, Inbox, Search } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { KIND_ICON, STATUS, Tile, type Kind } from "./icons";

export function Slip({ kind, no, href }: { kind: Kind; no: string; href?: string }) {
  const Icon = KIND_ICON[kind];
  const inside = <><Icon size={14} aria-hidden />{no}</>;
  return href ? <Link className={`slip k-${kind}`} href={href}>{inside}</Link> : <span className={`slip k-${kind}`}>{inside}</span>;
}

export function Head({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <header className="head"><div><h1>{title}</h1>{children && <p>{children}</p>}</div>{action}</header>;
}

export function Crumbs({ href, label, here }: { href: string; label: string; here: string }) {
  return <nav className="crumbs" aria-label="Breadcrumb"><Link href={href}>{label}</Link><ChevronRight size={14} aria-hidden /><span aria-current="page">{here}</span></nav>;
}

export function DocTitle({ kind, type, no }: { kind: Kind; type: string; no: string }) {
  return <div className="sheet-id"><Tile kind={kind} size={22} /><div><p>{type}</p><h1>{no}</h1></div></div>;
}

export function Status({ value, as }: { value: string; as?: string }) {
  const s = STATUS[value] ?? STATUS.open!;
  const Icon = s.icon;
  return <span className={`state ${s.tone}`}><Icon size={13} aria-hidden />{as ?? s.word}</span>;
}

/** Where a document is on its way. A cancelled document shows no track. */
export function Steps({ names, done }: { names: string[]; done: number }) {
  return (
    <ol className="steps">
      {names.map((name, i) => <li key={name} className={i < done ? "past" : undefined}>{i < done ? <CircleCheck size={20} aria-hidden /> : <Circle size={20} aria-hidden />}{name}{i < done && <span className="sr">, done</span>}</li>)}
    </ol>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty"><Inbox size={22} aria-hidden /><p>{children}</p></div>;
}

/** Search box and status tabs. Plain links and a plain form, so the view can be shared as a URL. */
export function Filters({ base, q, status, tabs, hint }: { base: string; q: string; status: string; tabs: [string, string][]; hint: string }) {
  const url = (s: string) => `${base}?${new URLSearchParams({ ...(q && { q }), ...(s && { status: s }) })}`;
  return (
    <div className="filters">
      <form role="search"><Search size={16} aria-hidden /><input key={q} type="search" name="q" defaultValue={q} placeholder={hint} aria-label={hint} />{status && <input type="hidden" name="status" value={status} />}</form>
      <nav className="tabs" aria-label="Filter by status">{[["", "All"] as [string, string], ...tabs].map(([value, label]) => <Link key={value} href={url(value)} aria-current={value === status ? "true" : undefined}>{label}</Link>)}</nav>
    </div>
  );
}
/** Reads the list filters out of the URL and ignores anything unexpected. */
export async function readFilters(params: Promise<Record<string, string | string[] | undefined>>, allowed: string[]) {
  const { q, status } = await params;
  return { q: typeof q === "string" ? q.trim().slice(0, 60) : "", status: typeof status === "string" && allowed.includes(status) ? status : "" };
}
export const like = (q: string) => `%${q.replace(/[\\%_]/g, "\\$&")}%`;

export function Chain({ title, links }: { title: string; links: { kind: Kind; no: string; href: string; what: string; status: string; as?: string }[] }) {
  return (
    <section>
      <h2>{title}</h2>
      {links.length === 0 ? <Empty>Nothing yet. Documents appear here as the work moves on.</Empty> : (
        <ul className="list">{links.map((l) => <li key={l.no}><Tile kind={l.kind} /><div><Link className="go" href={l.href}><b className="small">{l.no}</b></Link><small>{l.what}</small></div><Status value={l.status} as={l.as} /></li>)}</ul>
      )}
    </section>
  );
}

export function History({ rows }: { rows: { id: number; action: string; name: string; when: string }[] }) {
  return (
    <section>
      <h2>History</h2>
      {rows.length === 0 ? <Empty>No changes yet.</Empty> : <ul className="list">{rows.map((r) => <li key={r.id}><span className="tile"><Check size={16} aria-hidden /></span><div>{r.action}<small>{r.name}, {r.when}</small></div></li>)}</ul>}
    </section>
  );
}
