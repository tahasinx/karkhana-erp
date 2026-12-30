"use client";
import { Plus, Trash2 } from "lucide-react";
import { startTransition, useActionState, useState } from "react";
import { saveContact, saveItem, saveRecipe } from "@/app/actions";
import { UNITS } from "@/lib/units";
import { ActionForm, Outcome } from "./forms";
import { useI18n } from "./i18n";

type Contact = { id: number; kind: "customer" | "supplier"; name: string; phone: string; city: string; termsDays: number; leadDays: number; currency: string; chargesVat: boolean };

export function ContactForm({ contact, kinds, start, currencies }: { contact?: Contact; kinds: ("customer" | "supplier")[]; start: "customer" | "supplier"; currencies: string[] }) {
  const { t } = useI18n();
  const [kind, setKind] = useState(contact?.kind ?? start);
  return (
    <ActionForm action={saveContact} label={t(contact ? "Save changes" : "Add contact")} className="form-grid" keep>
      {contact ? <><input type="hidden" name="id" value={contact.id} /><input type="hidden" name="kind" value={kind} /></> : (
        <label className="field"><span>{t("Type")}</span><select name="kind" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>{kinds.map((x) => <option key={x} value={x}>{t(x === "customer" ? "Customer" : "Supplier")}</option>)}</select></label>
      )}
      <label className="field"><span>{t("Name")}</span><input name="name" required maxLength={80} defaultValue={contact?.name} /></label>
      <label className="field"><span>{t("Phone")}</span><input name="phone" type="tel" required maxLength={80} defaultValue={contact?.phone} /></label>
      <label className="field"><span>{t("City")}</span><input name="city" required maxLength={80} defaultValue={contact?.city} /></label>
      <label className="field"><span>{t("Currency")}</span><select name="currency" defaultValue={contact?.currency ?? "BDT"}>{currencies.map((c) => <option key={c}>{c}</option>)}</select></label>
      <label className="field"><span>{t("Days to pay")}</span><input name="terms" inputMode="numeric" required defaultValue={contact?.termsDays ?? 30} /></label>
      {kind === "supplier" && <label className="field"><span>{t("Days to deliver")}</span><input name="lead" inputMode="numeric" required defaultValue={contact?.leadDays ?? 3} /></label>}
      <label className="check"><input type="checkbox" name="vat" defaultChecked={contact?.chargesVat ?? true} />{t("VAT applies")}</label>
    </ActionForm>
  );
}

type ItemKind = "raw" | "component" | "finished";
type Item = { id: number; sku: string; name: string; kind: ItemKind; uom: string; vatRate: number; reorderLevel: number; salePrice: number; buyPrice: number; labourCost: number; makeDays: number; supplierId: number | null };

export function ItemForm({ item, locked, suppliers }: { item?: Item; locked?: boolean; suppliers: { id: number; name: string }[] }) {
  const { t } = useI18n();
  const [kind, setKind] = useState<ItemKind>(item?.kind ?? "raw");
  const names: Record<ItemKind, string> = { raw: t("Bought material"), component: t("Part made here"), finished: t("Finished product") };
  const taka = (paisa?: number) => (paisa ? paisa / 100 : "");
  return (
    <ActionForm action={saveItem} label={t(item ? "Save changes" : "Add item")} className="form-grid" keep>
      {item && <input type="hidden" name="id" value={item.id} />}
      {locked ? <><input type="hidden" name="kind" value={kind} /><input type="hidden" name="uom" value={item!.uom} /></> : <>
        <label className="field"><span>{t("Type")}</span><select name="kind" value={kind} onChange={(e) => setKind(e.target.value as ItemKind)}>{(Object.keys(names) as ItemKind[]).map((x) => <option key={x} value={x}>{names[x]}</option>)}</select></label>
        <label className="field"><span>{t("Unit")}</span><select name="uom" defaultValue={item?.uom ?? "pcs"}>{UNITS.map((u) => <option key={u} value={u}>{t(u)}</option>)}</select></label>
      </>}
      <label className="field"><span>{t("Name")}</span><input name="name" required maxLength={80} defaultValue={item?.name} /></label>
      <label className="field"><span>{t("Code")}</span><input name="sku" required maxLength={24} defaultValue={item?.sku} autoCapitalize="characters" /></label>
      {kind === "raw" && <>
        <label className="field"><span>{t("Supplier")}</span><select name="supplier" required defaultValue={item?.supplierId ?? ""}><option value="" disabled>{t("Choose")}</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label className="field"><span>{t("Buying price, ৳")}</span><input name="buy" inputMode="decimal" required defaultValue={taka(item?.buyPrice)} /></label>
      </>}
      {kind === "finished" && <label className="field"><span>{t("Selling price, ৳")}</span><input name="sale" inputMode="decimal" required defaultValue={taka(item?.salePrice)} /></label>}
      {kind !== "raw" && <>
        <label className="field"><span>{t("Labour for one, ৳")}</span><input name="labour" inputMode="decimal" defaultValue={taka(item?.labourCost)} /></label>
        <label className="field"><span>{t("Days to make")}</span><input name="days" inputMode="numeric" required defaultValue={item?.makeDays ?? 1} /></label>
      </>}
      <label className="field"><span>{t("VAT rate, %")}</span><input name="vat" inputMode="decimal" required defaultValue={(item?.vatRate ?? 1500) / 100} /></label>
      <label className="field"><span>{t("Reorder below")}</span><input name="reorder" inputMode="numeric" defaultValue={item?.reorderLevel ?? 0} /></label>
    </ActionForm>
  );
}

export function RecipeForm({ id, parts, recipe }: { id: number; parts: { id: number; name: string; uom: string }[]; recipe: { componentId: number; qty: number }[] }) {
  const { t } = useI18n();
  const [state, act, busy] = useActionState(saveRecipe, {});
  const [lines, setLines] = useState(() => (recipe.length ? recipe : [{ componentId: 0, qty: 1 }]).map((r, key) => ({ key, part: r.componentId ? String(r.componentId) : "", qty: String(r.qty) })));
  const change = (key: number, part: Partial<(typeof lines)[number]>) => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...part } : l)));
  return (
    <form action={act} className="stack" onSubmit={(e) => { e.preventDefault(); const data = new FormData(e.currentTarget); startTransition(() => act(data)); }}>
      <input type="hidden" name="id" value={id} />
      {lines.map((l) => {
        const unit = parts.find((p) => p.id === Number(l.part))?.uom;
        return (
          <div className="recipe-line" key={l.key}>
            <label className="field"><span>{t("Material")}</span><select name="part" required value={l.part} onChange={(e) => change(l.key, { part: e.target.value })}><option value="" disabled>{t("Choose")}</option>{parts.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label className="field"><span>{t("For one")}</span><input name="qty" inputMode="numeric" required value={l.qty} onChange={(e) => change(l.key, { qty: e.target.value })} /></label>
            <span>{unit ? t(unit) : ""}</span>
            <button type="button" className="ghost icon" aria-label={t("Remove this item")} disabled={lines.length === 1} onClick={() => setLines((all) => all.filter((x) => x.key !== l.key))}><Trash2 size={16} aria-hidden /></button>
          </div>
        );
      })}
      <div className="tools">
        <button type="button" className="quiet" onClick={() => setLines((all) => [...all, { key: all.at(-1)!.key + 1, part: "", qty: "1" }])}><Plus size={16} aria-hidden />{t("Add another item")}</button>
        <button disabled={busy}>{t("Save recipe")}</button>
      </div>
      <Outcome state={state} />
    </form>
  );
}
