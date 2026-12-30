import { and, asc, eq, sql } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { StepButton } from "@/components/forms";
import { Chain, Crumbs, DocTitle, History, Status, Steps } from "@/components/ui";
import { bomLines, getDb, items, lots, salesOrders, stockMoves, warehouses, workOrders } from "@/db";
import { isoDate } from "@/lib/format";
import { getI18n } from "@/lib/i18n/server";
import { toId } from "@/lib/params";
import { can } from "@/lib/permissions";
import { currentUser } from "@/lib/session";
import { stockByWarehouse } from "@/services/queries";

export default async function Work({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  const { t, n, cash, date } = await getI18n();
  const id = toId((await params).id);
  const db = getDb();
  const [row] = await db.select({ w: workOrders, product: items, so: salesOrders, site: warehouses }).from(workOrders).innerJoin(items, eq(items.id, workOrders.productId))
    .innerJoin(warehouses, eq(warehouses.id, workOrders.warehouseId)).leftJoin(salesOrders, eq(salesOrders.id, workOrders.salesOrderId)).where(eq(workOrders.id, id));
  if (!row) notFound();
  const { w, product, so, site } = row;
  const today = isoDate(new Date());
  const [bom, stock, batches] = await Promise.all([
    db.select({ b: bomLines, i: items }).from(bomLines).innerJoin(items, eq(items.id, bomLines.componentId)).where(eq(bomLines.productId, w.productId)).orderBy(asc(items.name)),
    stockByWarehouse(today),
    db.select({ id: lots.id, no: lots.no, item: items.name, uom: items.uom, qty: sql<number>`sum(${stockMoves.qty})` }).from(stockMoves).innerJoin(lots, eq(lots.id, stockMoves.lotId)).innerJoin(items, eq(items.id, lots.itemId))
      .where(and(eq(stockMoves.docNo, w.no))).groupBy(lots.id, items.id).orderBy(sql`sum(${stockMoves.qty}) desc`, asc(items.name)),
  ]);
  const planned = w.status === "planned";
  const live = planned || w.status === "released";
  const here = (itemId: number) => stock.find((s) => s.itemId === itemId && s.warehouseId === site.id)?.usable ?? 0;
  const money = can(user, "money.read") || can(user, "production.write");
  return (
    <>
      <Crumbs href="/production" label={t("Work orders")} here={w.no} />
      <div className="cols">
        <div>
          <article className="sheet">
            <div className="sheet-top"><DocTitle kind="work" type={t("Work order")} no={w.no} /><Status value={w.status} /></div>
            {w.status !== "cancelled" && <Steps names={[t("Planned"), t("Started"), t("Finished")]} done={{ planned: 1, released: 2, completed: 3 }[w.status]} />}
            <dl className="facts">
              <div><dt>{t("Make")}</dt><dd>{n(w.qty)} × {product.name}</dd></div>
              <div><dt>{t("Due")}</dt><dd className={live && w.dueOn < today ? "alert" : undefined}>{date(w.dueOn)}</dd></div>
              <div><dt>{t("Warehouse")}</dt><dd>{site.name}</dd></div>
              {w.releasedAt && <div><dt>{t("Started")}</dt><dd>{date(w.releasedAt)}</dd></div>}
              {w.completedAt && <div><dt>{t("Finished")}</dt><dd>{date(w.completedAt)}</dd></div>}
              {money && w.materialCost > 0 && <div><dt>{t("Materials used")}</dt><dd>{cash(w.materialCost)}</dd></div>}
              {money && w.status === "completed" && <div><dt>{t("Cost each, with labour")}</dt><dd>{cash(Math.round((w.materialCost + w.labourCost) / w.qty))}</dd></div>}
            </dl>
            <div className="scroll"><table>
              <thead><tr><th>{t("Material")}</th><th className="num">{t("For one")}</th><th className="num">{t("For this job")}</th>{planned && <th className="num">{t("In stock")}</th>}</tr></thead>
              <tbody>{bom.map(({ b, i }) => (
                <tr key={i.id}><td><Link href={`/stock/${i.id}`}>{i.name}</Link></td><td className="num">{n(b.qty)} {t(i.uom)}</td><td className="num">{n(b.qty * w.qty)} {t(i.uom)}</td>
                  {planned && <td className={`num ${here(i.id) < b.qty * w.qty ? "alert" : ""}`}>{n(here(i.id))} {t(i.uom)}</td>}</tr>
              ))}</tbody>
            </table></div>
            {can(user, "production.write") && live && <div className="acts">
              {planned ? <><StepButton name="releaseWork" id={id} label={t("Start work")} /><StepButton name="cancelWork" id={id} label={t("Cancel work order")} quiet /></> : <StepButton name="completeWork" id={id} label={t("Finish work")} />}
            </div>}
          </article>
          {batches.length > 0 && (
            <section><h2>{t("Batches used and made")}</h2><div className="scroll"><table>
              <thead><tr><th>{t("Batch")}</th><th>{t("Item")}</th><th className="num">{t("Change")}</th></tr></thead>
              <tbody>{batches.map((b) => <tr key={b.id}><td><Link href={`/stock/batches/${b.id}`}>{b.no}</Link></td><td>{b.item}</td><td className={`num ${b.qty > 0 ? "good" : ""}`}>{b.qty > 0 ? "+" : "−"}{n(Math.abs(b.qty))} {t(b.uom)}</td></tr>)}</tbody>
            </table></div></section>
          )}
        </div>
        <div className="side">
          {so && <Chain title={t("Made for")} links={[{ kind: "sales", no: so.no, href: `/sales/${so.id}`, what: t("Promised for {date}", { date: { date: so.dueDate } }), status: so.status }]} />}
          <History docNo={w.no} />
        </div>
      </div>
    </>
  );
}
