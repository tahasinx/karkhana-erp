import { and, asc, desc, eq, gt } from "drizzle-orm";
import { Pencil, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Crumbs, DocTitle, Empty, Status } from "@/components/ui";
import { bomLines, getDb, items, lots, parties, stockLevels, stockMoves, users, warehouses } from "@/db";
import { isoDate } from "@/lib/format";
import { getI18n } from "@/lib/i18n/server";
import { toId } from "@/lib/params";
import { can } from "@/lib/permissions";
import { currentUser } from "@/lib/session";

export default async function Item({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  const { t, n, cash, date, time, percent } = await getI18n();
  const id = toId((await params).id);
  const db = getDb();
  const [row] = await db.select({ i: items, supplier: parties.name, lead: parties.leadDays }).from(items).leftJoin(parties, eq(parties.id, items.supplierId)).where(eq(items.id, id));
  if (!row) notFound();
  const { i, supplier, lead } = row;
  const [uses, usedIn, shelves, moves] = await Promise.all([
    db.select({ q: bomLines.qty, i: items }).from(bomLines).innerJoin(items, eq(items.id, bomLines.componentId)).where(eq(bomLines.productId, id)).orderBy(asc(items.name)),
    db.select({ q: bomLines.qty, i: items }).from(bomLines).innerJoin(items, eq(items.id, bomLines.productId)).where(eq(bomLines.componentId, id)).orderBy(asc(items.name)),
    db.select({ lot: lots, qty: stockLevels.qty, site: warehouses.name }).from(stockLevels).innerJoin(lots, eq(lots.id, stockLevels.lotId)).innerJoin(warehouses, eq(warehouses.id, stockLevels.warehouseId))
      .where(and(eq(lots.itemId, id), gt(stockLevels.qty, 0))).orderBy(asc(lots.expiresOn), asc(lots.id)),
    db.select({ m: stockMoves, by: users.name, lot: lots.no, site: warehouses.name }).from(stockMoves).innerJoin(users, eq(users.id, stockMoves.userId)).innerJoin(lots, eq(lots.id, stockMoves.lotId)).innerJoin(warehouses, eq(warehouses.id, stockMoves.warehouseId))
      .where(eq(stockMoves.itemId, id)).orderBy(desc(stockMoves.id)).limit(100),
  ]);
  const values = can(user, "money.read");
  const today = isoDate(new Date());
  let running = i.qtyOnHand;
  const recipe = (title: string, list: typeof uses, own: boolean) => list.length > 0 && (
    <section><h2>{title}</h2><table><tbody>
      {list.map(({ q, i: x }) => <tr key={x.id}><td><Link href={`/stock/${x.id}`}>{x.name}</Link></td><td className="num">{t("{n} {unit} for one", { n: q, unit: t(own ? x.uom : i.uom) })}</td></tr>)}
    </tbody></table></section>
  );
  return (
    <>
      <Crumbs href="/stock" label={t("Stock")} here={i.name} />
      <article className="sheet">
        <div className="sheet-top"><DocTitle kind="stock" type={i.sku} no={i.name} /><div className="tools"><Status value={!i.active ? "archived" : i.qtyOnHand < i.reorderLevel ? "low" : "ok"} as={i.active && i.qtyOnHand < i.reorderLevel ? t("Below reorder level") : undefined} />{can(user, "items.write") && <Link className="btn quiet" href={`/stock/${id}/edit`}><Pencil size={15} aria-hidden />{t("Edit")}</Link>}</div></div>
        <dl className="facts" style={{ marginBottom: 0 }}>
          <div><dt>{t("In stock")}</dt><dd>{n(i.qtyOnHand)} {t(i.uom)}</dd></div><div><dt>{t("Reorder below")}</dt><dd>{n(i.reorderLevel)} {t(i.uom)}</dd></div>
          {values && i.qtyOnHand > 0 && <div><dt>{t("Average cost each")}</dt><dd>{cash(Math.round(i.stockValue / i.qtyOnHand))}</dd></div>}
          {supplier && <div><dt>{t("Bought from")}</dt><dd>{supplier}</dd></div>}
          <div><dt>{t(supplier ? "Supplier needs" : "Making takes")}</dt><dd>{t("{n} days", { n: supplier ? lead ?? 0 : i.makeDays })}</dd></div>
          <div><dt>{t("VAT")}</dt><dd>{percent(i.vatRate)}</dd></div>
        </dl>
      </article>
      {i.kind !== "raw" && uses.length === 0 && <p className="warn"><TriangleAlert size={16} aria-hidden />{t("This item has no recipe yet, so it cannot be made or planned.")}</p>}
      <section><h2>{t("Batches in stock")}</h2>
        {shelves.length === 0 ? <Empty>{t("There is no stock of this item.")}</Empty> : (
          <div className="scroll framed"><table><thead><tr><th>{t("Batch")}</th><th>{t("Supplier batch")}</th><th>{t("Warehouse")}</th><th>{t("Arrived")}</th><th>{t("Expires on")}</th><th className="num">{t("Quantity")}</th></tr></thead>
            <tbody>{shelves.map(({ lot, qty, site }) => <tr key={lot.id + site}><td><Link href={`/stock/batches/${lot.id}`}>{lot.no}</Link></td><td>{lot.supplierBatch}</td><td>{site}</td><td className="date">{date(lot.createdAt)}</td>
              <td className="date">{lot.expiresOn && (lot.expiresOn < today ? <Status value="expired" /> : date(lot.expiresOn))}</td><td className="num">{n(qty)} {t(i.uom)}</td></tr>)}</tbody></table></div>
        )}
      </section>
      {recipe(t("Made from"), uses, true)}{recipe(t("Used in"), usedIn, false)}
      <section><h2>{t("Movements")}</h2>
        {moves.length === 0 ? <Empty>{t("This item has not moved yet.")}</Empty> : (
          <div className="scroll framed"><table><thead><tr><th>{t("When")}</th><th>{t("What happened")}</th><th>{t("Batch")}</th><th>{t("Warehouse")}</th><th className="num">{t("Change")}</th><th className="num">{t("Balance")}</th></tr></thead>
            <tbody>{moves.map(({ m, by, lot, site }) => {
              const after = running; running -= m.qty;
              return <tr key={m.id}><td className="date">{time(m.createdAt)}<small>{by}</small></td><td>{t(m.note, m.noteParams)}<small>{m.docNo}</small></td><td className="date">{lot}</td><td>{site}</td><td className={`num ${m.qty > 0 ? "good" : ""}`}>{m.qty > 0 ? "+" : "−"}{n(Math.abs(m.qty))}</td><td className="num">{n(after)}</td></tr>;
            })}</tbody></table></div>
        )}
      </section>
    </>
  );
}
