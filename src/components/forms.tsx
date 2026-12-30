"use client";
import { BadgeCheck, Ban, Banknote, CircleCheck, CirclePlay, ClipboardList, PackageCheck, Plus, Trash2, TriangleAlert, Truck, type LucideIcon } from "lucide-react";
import { useActionState, useState, type ReactNode } from "react";
import { createOrder, step, type State, type Step } from "@/app/actions";
import { parseTaka, taka } from "@/lib/format";

type Action = (state: State, form: FormData) => Promise<State>;

function Outcome({ state }: { state: State }) {
  if (state.error) return <p role="alert" className="error"><TriangleAlert size={16} aria-hidden />{state.error}</p>;
  if (state.done) return <p role="status" className="done"><CircleCheck size={16} aria-hidden />{state.done}</p>;
  return null;
}

const STEP_ICON: Record<Step, LucideIcon> = {
  confirmSale: BadgeCheck, cancelSale: Ban, planSale: ClipboardList, deliverSale: Truck, approvePurchase: BadgeCheck, cancelPurchase: Ban,
  receivePurchase: PackageCheck, releaseWork: CirclePlay, completeWork: CircleCheck, cancelWork: Ban, approveLeave: BadgeCheck, rejectLeave: Ban, payPayroll: Banknote,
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

export function ActionForm({ action, label, children, className = "stack" }: { action: Action; label: string; children: ReactNode; className?: string }) {
  const [state, act, busy] = useActionState(action, {});
  return (
    <form action={act}>
      <div className={className}>{children}<div><button disabled={busy}>{label}</button></div></div>
      <Outcome state={state} />
    </form>
  );
}

export function PayForm({ action, id, open, label }: { action: Action; id: number; open: number; label: string }) {
  const [state, act, busy] = useActionState(action, {});
  return (
    <form action={act}>
      <div className="pay">
        <input type="hidden" name="id" value={id} />
        <input key={open} name="amount" inputMode="decimal" defaultValue={open / 100} aria-label={`${label} amount in taka`} />
        <button className="quiet" disabled={busy}>{label}</button>
      </div>
      <Outcome state={state} />
    </form>
  );
}

type Choice = { id: number; name: string; uom: string; price: number };

export function OrderForm({ kind, parties, items, due }: { kind: "sale" | "purchase"; parties: { id: number; name: string }[]; items: Choice[]; due?: string }) {
  const [state, act, busy] = useActionState(createOrder, {});
  const [party, setParty] = useState("");
  const [date, setDate] = useState(due ?? "");
  const [lines, setLines] = useState([{ key: 0, item: "", qty: "1", price: "" }]);
  const change = (key: number, part: Partial<(typeof lines)[number]>) => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...part } : l)));
  const sum = (l: (typeof lines)[number]) => (/^\d+$/.test(l.qty) ? Number(l.qty) : 0) * (parseTaka(l.price) ?? 0);

  return (
    <form action={act} style={{ display: "grid", gap: "1.5rem" }}>
      <input type="hidden" name="kind" value={kind} />
      <div className="row">
        <label className="field"><span>{kind === "sale" ? "Customer" : "Supplier"}</span>
          <select name="party" required value={party} onChange={(e) => setParty(e.target.value)}>
            <option value="">Choose</option>
            {parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        {kind === "sale" && <label className="field"><span>Promised date</span><input type="date" name="due" required value={date} onChange={(e) => setDate(e.target.value)} /></label>}
      </div>
      <div className="lines">
        {lines.map((l) => (
          <div className="line" key={l.key}>
            <label className="field"><span>Item</span>
              <select name="item" required value={l.item} onChange={(e) => {
                const found = items.find((i) => i.id === Number(e.target.value));
                change(l.key, { item: e.target.value, price: found ? String(found.price / 100) : "" });
              }}>
                <option value="">Choose</option>
                {items.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.uom})</option>)}
              </select>
            </label>
            <label className="field"><span>Quantity</span><input name="qty" inputMode="numeric" required value={l.qty} onChange={(e) => change(l.key, { qty: e.target.value })} /></label>
            <label className="field"><span>Price each, ৳</span><input name="price" inputMode="decimal" required value={l.price} onChange={(e) => change(l.key, { price: e.target.value })} /></label>
            <output>{taka(sum(l))}</output>
            <button type="button" className="ghost icon" aria-label="Remove this item" disabled={lines.length === 1} onClick={() => setLines((all) => all.filter((x) => x.key !== l.key))}><Trash2 size={16} aria-hidden /></button>
          </div>
        ))}
        <div><button type="button" className="quiet" onClick={() => setLines((all) => [...all, { key: all.at(-1)!.key + 1, item: "", qty: "1", price: "" }])}><Plus size={16} aria-hidden />Add another item</button></div>
      </div>
      <p>Order total <strong>{taka(lines.reduce((s, l) => s + sum(l), 0))}</strong></p>
      <div><button disabled={busy}>{kind === "sale" ? "Create sales order" : "Create purchase order"}</button></div>
      <Outcome state={state} />
    </form>
  );
}
