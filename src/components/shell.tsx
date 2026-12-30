"use client";
import { ChevronsUpDown, FileClock, House, KeyRound, LayoutDashboard, LogOut, Menu, PanelLeft, Plus, Search, X, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { logout, search } from "@/app/actions";
import type { Hit } from "@/services/queries";
import { LanguageButton, useI18n } from "./i18n";
import { KIND_ICON, Mark, Tile, type Kind } from "./icons";
import { ThemeButton } from "./theme";

export type NavLink = { href: string; label: string; icon: Kind | "home" | "history"; count?: number };
type Props = { groups: { title: string; links: NavLink[] }[]; create: NavLink[]; user: { name: string; job: string }; slim: boolean; children: ReactNode };
const iconOf = (i: NavLink["icon"]): LucideIcon => (i === "home" ? LayoutDashboard : i === "history" ? FileClock : KIND_ICON[i]);

/** A small menu that closes on Escape, on an outside click and after a choice. */
function Pop({ label, className, trigger, children }: { label: string; className: string; trigger: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); box.current?.querySelector("button")?.focus(); } };
    document.addEventListener("pointerdown", away); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", key); };
  }, [open]);
  return (
    <div ref={box} className={className === "who-am" ? "me" : "menu"}>
      <button type="button" className={className} aria-expanded={open} aria-label={label} onClick={() => setOpen(!open)}>{trigger}</button>
      {open && <div className="pop" onClick={() => setTimeout(() => setOpen(false))}>{children}</div>}
    </div>
  );
}

function Palette({ pages, open, close }: { pages: NavLink[]; open: boolean; close: () => void }) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [text, setText] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [at, setAt] = useState(0);
  useEffect(() => { if (open) { setText(""); setHits([]); setAt(0); dialog.current?.showModal(); } else dialog.current?.close(); }, [open]);
  useEffect(() => {
    let live = true;
    const wait = setTimeout(async () => {
      const found = text.trim().length < 2 ? [] : await search(text).catch(() => []);
      if (live) { setHits(found); setAt(0); }
    }, 160);
    return () => { live = false; clearTimeout(wait); };
  }, [text]);
  const rows = [
    ...pages.filter((p) => p.label.toLowerCase().includes(text.trim().toLowerCase())).map((p) => ({ href: p.href, title: p.label, detail: t("Page"), icon: p.icon })),
    ...hits.map((h) => ({ href: h.href, title: h.title, detail: h.detail, icon: h.kind as NavLink["icon"] })),
  ];
  return (
    <dialog ref={dialog} className="palette" aria-label={t("Search")} onClose={close} onClick={(e) => e.target === dialog.current && close()}>
      <header><Search size={18} aria-hidden /><input autoFocus value={text} placeholder={t("Search orders, items, customers and pages")} aria-label={t("Search")} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setAt((n) => Math.min(n + 1, rows.length - 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setAt((n) => Math.max(n - 1, 0)); }
          if (e.key === "Enter" && rows[at]) { router.push(rows[at].href); close(); }
        }} /><button type="button" className="ghost icon" aria-label={t("Close search")} onClick={close}><X size={16} aria-hidden /></button></header>
      <div className="hits">
        {rows.length === 0 && <p>{text.trim().length < 2 ? t("Type at least two letters.") : t("Nothing matches. Try an order number, an item or a customer.")}</p>}
        {rows.map((r, i) => {
          const Icon = r.icon === "home" || r.icon === "history" ? iconOf(r.icon) : null;
          return <Link key={r.href + r.title} href={r.href} className={i === at ? "on" : undefined} onMouseEnter={() => setAt(i)} onClick={close}>{Icon ? <span className="tile"><Icon size={16} aria-hidden /></span> : <Tile kind={r.icon as Kind} />}{r.title}<small>{r.detail}</small></Link>;
        })}
      </div>
    </dialog>
  );
}

export function Shell({ groups, create, user, slim: startSlim, children }: Props) {
  const path = usePathname();
  const { t, n } = useI18n();
  const [slim, setSlim] = useState(startSlim);
  const [open, setOpen] = useState(false);
  const [finding, setFinding] = useState(false);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setFinding(true); }
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  return (
    <div className="shell" data-slim={slim} data-open={open}>
      <a className="skip" href="#main">{t("Skip to content")}</a>
      <button type="button" className="scrim" aria-label={t("Close menu")} tabIndex={-1} onClick={() => setOpen(false)} />
      <aside className="side-bar">
        <Link className="brand" href="/dashboard" aria-label={t("Dashboard")}><Mark /><span>{t("Karkhana")}<small>Shapla Cycle Works</small></span></Link>
        <nav aria-label={t("Main menu")} className="stack">
          {groups.map((g) => (
            <div className="group" key={g.title}><p>{g.title}</p><ul>
              {g.links.map((l) => {
                const Icon = iconOf(l.icon);
                return <li key={l.href}><Link href={l.href} title={slim ? l.label : undefined} aria-current={path === l.href || path.startsWith(`${l.href}/`) ? "page" : undefined}><Icon size={16} aria-hidden /><span className={slim ? "label sr" : "label"}>{l.label}</span>{l.count ? <span className="n" aria-label={t("{n} waiting", { n: l.count })}>{n(l.count)}</span> : null}</Link></li>;
              })}
            </ul></div>
          ))}
        </nav>
        <Pop label={t("Account menu for {name}", { name: user.name })} className="who-am" trigger={<><span className="face-dot" aria-hidden>{user.name.split(" ").map((w) => w[0]).join("").slice(0, 2)}</span><span className="me-text">{user.name}<small>{user.job}</small></span><ChevronsUpDown size={15} className="more" aria-hidden /></>}>
          <Link href="/account"><KeyRound size={16} aria-hidden />{t("Change password")}</Link>
          <Link href="/"><House size={16} aria-hidden />{t("Home page")}</Link>
          <form action={logout}><button><LogOut size={16} aria-hidden />{t("Sign out")}</button></form>
        </Pop>
      </aside>
      <div>
        <header className="top">
          <button type="button" className="ghost icon only-small" aria-label={t("Open menu")} aria-expanded={open} onClick={() => setOpen(true)}><Menu size={18} aria-hidden /></button>
          <button type="button" className="ghost icon only-wide" aria-label={t(slim ? "Widen menu" : "Narrow menu")} onClick={() => { document.cookie = `slim=${!slim}; path=/; max-age=31536000; samesite=lax`; setSlim(!slim); }}><PanelLeft size={17} aria-hidden /></button>
          <button type="button" className="quiet find" onClick={() => setFinding(true)}><Search size={15} aria-hidden />{t("Search")}<kbd className="only-wide">Ctrl K</kbd></button>
          <span className="gap" />
          {create.length > 0 && <Pop label={t("Create")} className="create" trigger={<><Plus size={16} aria-hidden /><span className="btn-text">{t("Create")}</span></>}>{create.map((c) => { const Icon = iconOf(c.icon); return <Link key={c.href} href={c.href}><Icon size={16} aria-hidden />{c.label}</Link>; })}</Pop>}
          <LanguageButton /><ThemeButton />
        </header>
        <main className="main" id="main">{children}</main>
      </div>
      <Palette pages={groups.flatMap((g) => g.links)} open={finding} close={() => setFinding(false)} />
    </div>
  );
}
