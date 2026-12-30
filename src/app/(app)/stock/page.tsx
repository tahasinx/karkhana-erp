import { and, asc, desc, eq, gt, sql } from "drizzle-orm";
import { ArrowRightLeft, Plus } from "lucide-react";
import Link from "next/link";
import { addWarehouse, transferStock } from "@/app/actions";
import { ActionForm } from "@/components/forms";
import { Head, Status } from "@/components/ui";
import { getDb, items, lots, stockLevels, warehouses } from "@/db";
import { isoDate, shiftDate } from "@/lib/format";
import { k } from "@/lib/i18n";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { can } from "@/lib/permissions";
import { currentUser } from "@/lib/session";
import { stockByWarehouse } from "@/services/queries";

export const generateMetadata = pageTitle("Stock");
const GROUPS = [["finished", k("Finished products")], ["component", k("Parts made here")], ["raw", k("Bought materials")]] as const;

export default async function Stock() {
  const user = await currentUser();
  const { t, n, cash, date } = await getI18n();
  const db = getDb();
  const today = isoDate(new Date());
  const [all, sites, levels, expiring] = await Promise.all([
    db.select().from(items).orderBy(desc(items.active), asc(items.name)), db.select().from(warehouses).orderBy(desc(warehouses.isFactory), asc(warehouses.name)), stockByWarehouse(today),
    db.select({ id: lots.id, no: lots.no, item: items.name, uom: items.uom, expiresOn: lots.expiresOn, qty: sql<number>`sum(${stockLevels.qty})` }).from(lots)
      .innerJoin(items, eq(items.id, lots.itemId)).innerJoin(stockLevels, eq(stockLevels.lotId, lots.id)).where(and(gt(stockLevels.qty, 0), sql`${lots.expiresOn} < ${shiftDate(today, 30)}`)).groupBy(lots.id, items.id).orderBy(asc(lots.expiresOn)),
  ]);
  const values = can(user, "money.read");
  const at = (itemId: number, siteId: number) => levels.find((l) => l.itemId === itemId && l.warehouseId === siteId)?.qty ?? 0;
  return (
    <>
      <Head title={t("Stock")} action={can(user, "items.write") && <Link className="btn" href="/stock/new"><Plus size={16} aria-hidden />{t("New item")}</Link>}>{t("Open an item to see its batches and every movement behind its number.")}</Head>
      {(can(user, "stock.move") || can(user, "stock.setup")) && (
        <section id="move">
          {can(user, "stock.move") && sites.length > 1 && <details><summary><ArrowRightLeft size={16} aria-hidden />{t("Move stock between warehouses")}</summary>
            <ActionForm action={transferStock} label={t("Move stock")} className="row">
              <label className="field"><span>{t("Item")}</span><select name="itemId" required defaultValue=""><option value="" disabled>{t("Choose")}</option>{all.filter((i) => i.qtyOnHand > 0).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
              <label className="field"><span>{t("Quantity")}</span><input name="qty" inputMode="numeric" required /></label>
              <label className="field"><span>{t("From")}</span><select name="fromId" defaultValue={sites[0]!.id}>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
              <label className="field"><span>{t("To")}</span><select name="toId" defaultValue={sites[1]!.id}>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
            </ActionForm></details>}
          {can(user, "stock.setup") && <details><summary><Plus size={16} aria-hidden />{t("New warehouse")}</summary>
            <ActionForm action={addWarehouse} label={t("Add warehouse")} className="row"><label className="field"><span>{t("Name")}</span><input name="name" required maxLength={60} /></label><label className="field"><span>{t("City")}</span><input name="city" required maxLength={60} /></label></ActionForm></details>}
        </section>
      )}
      {expiring.length > 0 && (
        <section><h2>{t("Batches expiring within 30 days")}</h2><div className="scroll framed"><table>
          <thead><tr><th>{t("Batch")}</th><th>{t("Item")}</th><th>{t("Expires on")}</th><th className="num">{t("In stock")}</th></tr></thead>
          <tbody>{expiring.map((l) => <tr key={l.id}><td><Link href={`/stock/batches/${l.id}`}>{l.no}</Link></td><td>{l.item}</td><td className={`date ${l.expiresOn! < today ? "alert" : ""}`}>{date(l.expiresOn!)}</td><td className="num">{n(l.qty)} {t(l.uom)}</td></tr>)}</tbody>
        </table></div></section>
      )}
      {GROUPS.map(([kind, title]) => (
        <section key={kind}><h2>{t(title)}</h2><div className="scroll framed"><table>
          <thead><tr><th>{t("Item")}</th>{sites.map((s) => <th key={s.id} className="num">{s.name}</th>)}<th className="num">{t("All stock")}</th><th>{t("Level")}</th><th className="num">{t("Reorder below")}</th>{values && <th className="num">{t("Value at cost")}</th>}</tr></thead>
          <tbody>{all.filter((i) => i.kind === kind).map((i) => (
            <tr key={i.id} className={i.active ? undefined : "archived"}><td><Link href={`/stock/${i.id}`}>{i.name}</Link><small>{i.sku}</small></td>{sites.map((s) => <td key={s.id} className="num muted">{n(at(i.id, s.id))}</td>)}
              <td className={`num ${i.qtyOnHand < i.reorderLevel ? "alert" : ""}`}>{n(i.qtyOnHand)} {t(i.uom)}</td><td><Status value={!i.active ? "archived" : i.qtyOnHand < i.reorderLevel ? "low" : "ok"} /></td>
              <td className="num muted">{n(i.reorderLevel)}</td>{values && <td className="num">{cash(i.stockValue)}</td>}</tr>
          ))}</tbody>
        </table></div></section>
      ))}
    </>
  );
}
