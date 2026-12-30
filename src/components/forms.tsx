"use client";
import { Archive, ArchiveRestore, BadgeCheck, Ban, Banknote, CircleCheck, CirclePlay, ClipboardList, PackageCheck, Plus, Trash2, TriangleAlert, Truck, Undo2, type LucideIcon } from "lucide-react";
import { startTransition, useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import { createOrder, step, type State, type Step } from "@/app/actions";
import { parseTaka } from "@/lib/format";
import { toLatin } from "@/lib/i18n";
import { fromBase } from "@/lib/money";
import { useI18n } from "./i18n";

export type Action = (state: State, form: FormData) => Promise<State>;

export function Outcome({ state }: { state: State }) {
  const { t } = useI18n();
  if (state.error) return <p role="alert" className="error"><TriangleAlert size={16} aria-hidden />{t(state.error)}</p>;
  if (state.done) return <p role="status" className="done"><CircleCheck size={16} aria-hidden />{t(state.done)}</p>;
  return null;
}

const STEP_ICON: Record<Step, LucideIcon> = {
  confirmSale: BadgeCheck, cancelSale: Ban, planSale: ClipboardList, closeSale: PackageCheck, approvePurchase: BadgeCheck, cancelPurchase: Ban,
  closePurchase: PackageCheck, releaseWork: CirclePlay, completeWork: CircleCheck, cancelWork: Ban, approveLeave: BadgeCheck, rejectLeave: Ban, payPayroll: Banknote,
  archiveItem: Archive, restoreItem: ArchiveRestore, archiveContact: Archive, restoreContact: ArchiveRestore, blockUser: Ban, unblockUser: CircleCheck,
};

export function StepButton({ name, id, label, quiet }: { name: Step; id: number; label: string; quiet?: boolean }) {
  const [state, act, busy] = useActionState(step, {});
  const Icon = STEP_ICON[name];
  return (
    <form action={act}>
      <input type="hidden" name="step" value={name} /><input type="hidden" name="id" value={id} />
      <button className={quiet ? "quiet" : undefined} disabled={busy}><Icon size={16} aria-hidden />{label}</button>
      <Outcome state={state} />
    </form>
  );
}

/**
 * React empties a form after its action runs, even when the answer is an error. Submitting by hand keeps
 * what was typed, and clears the form only after a success. Forms that edit a record always keep their values.
 */
export function ActionForm({ action, label, children, className = "stack", keep }: { action: Action; label: string; children: ReactNode; className?: string; keep?: boolean }) {
  const [state, act, busy] = useActionState(action, {});
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state.done && !keep) form.current?.reset(); }, [state, keep]);
  return (
    <form ref={form} action={act} onSubmit={(e) => { e.preventDefault(); const data = new FormData(e.currentTarget); startTransition(() => act(data)); }}>
      <div className={className}>{children}<div className="wide"><button disabled={busy}>{label}</button></div></div>
      <Outcome state={state} />
    </form>
  );
}

export function PayForm({ action, id, open, label, currency }: { action: Action; id: number; open: number; label: string; currency: string }) {
  const { t } = useI18n();
  const [state, act, busy] = useActionState(action, {});
  return (
    <form action={act}>
      <div className="pay">
        <input type="hidden" name="id" value={id} />
        <input key={open} name="amount" inputMode="decimal" defaultValue={open / 100} aria-label={t("{action}: amount in {currency}", { action: label, currency })} />
        <button className="quiet" disabled={busy}>{label}</button>
      </div>
      <Outcome state={state} />
    </form>
  );
}

/** Quantities per line, for sending or accepting part of an order. */
export function PieceForm({ action, id, seen, lines, label, icon, batches }: {
  action: Action; id: number; seen: number; label: string; icon: "send" | "accept"; batches?: boolean;
  lines: { id: number; name: string; uom: string; open: number; suggest: number }[];
}) {
  const { t } = useI18n();
  const [state, act, busy] = useActionState(action, {});
  const Icon = icon === "send" ? Truck : PackageCheck;
  return (
    <form action={act}>
      <input type="hidden" name="id" value={id} /><input type="hidden" name="seen" value={seen} />
      <div className="pieces" key={seen}>
        {lines.map((l) => (
          <div key={l.id} className={batches ? "piece with-batch" : "piece"}>
            <span>{l.name}<small>{t("{n} {unit} still open", { n: l.open, unit: t(l.uom) })}</small></span>
            <label className="field"><span>{t("Quantity")}</span><input name={`qty-${l.id}`} inputMode="numeric" defaultValue={l.suggest} aria-label={`${t("Quantity")}, ${l.name}`} /></label>
            {batches && <label className="field"><span>{t("Supplier batch")}</span><input name={`batch-${l.id}`} maxLength={60} aria-label={`${t("Supplier batch")}, ${l.name}`} /></label>}
            {batches && <label className="field"><span>{t("Expires on")}</span><input type="date" name={`expiry-${l.id}`} aria-label={`${t("Expires on")}, ${l.name}`} /></label>}
          </div>
        ))}
        <div><button disabled={busy}><Icon size={16} aria-hidden />{label}</button></div>
      </div>
      <Outcome state={state} />
    </form>
  );
}

export function ReturnForm({ action, kind, line, most }: { action: Action; kind: "sale" | "purchase"; line: number; most: number }) {
  const { t } = useI18n();
  return (
    <details><summary><Undo2 size={15} aria-hidden />{t(kind === "sale" ? "Take goods back" : "Send goods back")}</summary>
      <ActionForm action={action} label={t("Record return and credit")} className="row">
        <input type="hidden" name="kind" value={kind} /><input type="hidden" name="line" value={line} />
        <label className="field"><span>{t("Quantity, up to {n}", { n: most })}</span><input name="qty" inputMode="numeric" defaultValue="1" required /></label>
        <label className="field"><span>{t("Reason")}</span><input name="reason" required maxLength={200} /></label>
        {kind === "sale" && <label className="check"><input type="checkbox" name="restock" defaultChecked />{t("Good enough to sell again")}</label>}
      </ActionForm>
    </details>
  );
}

type Choice = { id: number; name: string; uom: string; price: number; vatRate: number };
type Party = { id: number; name: string; currency: string; rate: number; chargesVat: boolean };

export function OrderForm({ kind, parties, items, warehouses, due }: { kind: "sale" | "purchase"; parties: Party[]; items: Choice[]; warehouses: { id: number; name: string }[]; due: string }) {
  const { t, cash } = useI18n();
  const [state, act, busy] = useActionState(createOrder, {});
  const [partyId, setParty] = useState("");
  const [site, setSite] = useState(String(warehouses[0]?.id ?? ""));
  const [date, setDate] = useState(due);
  const [lines, setLines] = useState([{ key: 0, item: "", qty: "1", price: "" }]);
  const party = parties.find((p) => p.id === Number(partyId));
  const currency = party?.currency ?? "BDT";
  const change = (key: number, part: Partial<(typeof lines)[number]>) => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...part } : l)));
  const suggest = (item: string, rate: number) => {
    const found = items.find((i) => i.id === Number(item));
    return found ? String(fromBase(found.price, rate) / 100) : "";
  };
  const amount = (l: (typeof lines)[number]) => {
    const n = toLatin(l.qty).replace(/[,\s]/g, "");
    return (/^\d+$/.test(n) ? Number(n) : 0) * (parseTaka(toLatin(l.price)) ?? 0);
  };
  const net = lines.reduce((s, l) => s + amount(l), 0);
  const vat = party?.chargesVat === false ? 0 : lines.reduce((s, l) => s + Math.round((amount(l) * (items.find((i) => i.id === Number(l.item))?.vatRate ?? 0)) / 10_000), 0);

  return (
    <form action={act} style={{ display: "grid", gap: "1.5rem" }}>
      <input type="hidden" name="kind" value={kind} />
      <div className="row">
        <label className="field"><span>{t(kind === "sale" ? "Customer" : "Supplier")}</span>
          <select name="party" required value={partyId} onChange={(e) => {
            setParty(e.target.value);
            // Prices are suggested in the other party's currency, so they change with it.
            const next = parties.find((p) => p.id === Number(e.target.value));
            if (next && next.currency !== currency) setLines((all) => all.map((l) => ({ ...l, price: suggest(l.item, next.rate) })));
          }}>
            <option value="">{t("Choose")}</option>
            {parties.map((p) => <option key={p.id} value={p.id}>{p.name}{p.currency === "BDT" ? "" : ` (${p.currency})`}</option>)}
          </select>
        </label>
        <label className="field"><span>{t(kind === "sale" ? "Ships from" : "Deliver to")}</span>
          <select name="warehouse" required value={site} onChange={(e) => setSite(e.target.value)}>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
        <label className="field"><span>{t(kind === "sale" ? "Promised date" : "Expected arrival")}</span><input type="date" name={kind === "sale" ? "due" : "expected"} required value={date} onChange={(e) => setDate(e.target.value)} /></label>
      </div>
      <div className="lines">
        {lines.map((l) => (
          <div className="line" key={l.key}>
            <label className="field"><span>{t("Item")}</span>
              <select name="item" required value={l.item} onChange={(e) => change(l.key, { item: e.target.value, price: suggest(e.target.value, party?.rate ?? 1e6) })}>
                <option value="">{t("Choose")}</option>
                {items.map((i) => <option key={i.id} value={i.id}>{i.name} ({t(i.uom)})</option>)}
              </select>
            </label>
            <label className="field"><span>{t("Quantity")}</span><input name="qty" inputMode="numeric" required value={l.qty} onChange={(e) => change(l.key, { qty: e.target.value })} /></label>
            <label className="field"><span>{t("Price each, {currency}", { currency })}</span><input name="price" inputMode="decimal" required value={l.price} onChange={(e) => change(l.key, { price: e.target.value })} /></label>
            <output>{cash(amount(l), currency)}</output>
            <button type="button" className="ghost icon" aria-label={t("Remove this item")} disabled={lines.length === 1} onClick={() => setLines((all) => all.filter((x) => x.key !== l.key))}><Trash2 size={16} aria-hidden /></button>
          </div>
        ))}
        <div><button type="button" className="quiet" onClick={() => setLines((all) => [...all, { key: all.at(-1)!.key + 1, item: "", qty: "1", price: "" }])}><Plus size={16} aria-hidden />{t("Add another item")}</button></div>
      </div>
      <dl className="facts" style={{ margin: 0, maxWidth: "34rem" }}>
        <div><dt>{t("Before VAT")}</dt><dd>{cash(net, currency)}</dd></div><div><dt>{t("VAT")}</dt><dd>{cash(vat, currency)}</dd></div><div><dt>{t("Order total")}</dt><dd>{cash(net + vat, currency)}</dd></div>
      </dl>
      <div><button disabled={busy}>{t(kind === "sale" ? "Create sales order" : "Create purchase order")}</button></div>
      <Outcome state={state} />
    </form>
  );
}
