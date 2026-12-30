import { and, asc, eq, gt } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Crumbs, DocTitle, Empty, Slip, Status } from "@/components/ui";
import { getDb, items, lots, purchaseOrders, receipts, parties, stockLevels, warehouses } from "@/db";
import { isoDate } from "@/lib/format";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { toId } from "@/lib/params";
import { currentUser } from "@/lib/session";
import { traceLot, type BatchLink } from "@/services/queries";

export const generateMetadata = pageTitle("Batch");

export default async function Batch({ params }: { params: Promise<{ id: string }> }) {
  await currentUser();
  const { t, n, date } = await getI18n();
  const id = toId((await params).id);
  const db = getDb();
  const [row] = await db.select({ lot: lots, item: items }).from(lots).innerJoin(items, eq(items.id, lots.itemId)).where(eq(lots.id, id));
  if (!row) notFound();
  const { lot, item } = row;
  const [trace, places, [source]] = await Promise.all([
    traceLot(id, lot.docNo),
    db.select({ name: warehouses.name, qty: stockLevels.qty }).from(stockLevels).innerJoin(warehouses, eq(warehouses.id, stockLevels.warehouseId)).where(and(eq(stockLevels.lotId, id), gt(stockLevels.qty, 0))).orderBy(asc(warehouses.name)),
    db.select({ id: purchaseOrders.id, no: purchaseOrders.no, name: parties.name }).from(receipts).innerJoin(purchaseOrders, eq(purchaseOrders.id, receipts.orderId)).innerJoin(parties, eq(parties.id, purchaseOrders.supplierId)).where(eq(receipts.no, lot.docNo)),
  ]);
  const table = (list: BatchLink[], unit?: string) => (
    <div className="scroll"><table><thead><tr><th>{t("Batch")}</th><th>{t("Item")}</th><th>{t("Work order")}</th><th className="num">{t("Used")}</th></tr></thead>
      <tbody>{list.map((l) => <tr key={l.lotId + l.docNo}><td><Link href={`/stock/batches/${l.lotId}`}>{l.no}</Link></td><td>{l.item}</td><td>{l.docNo}</td><td className="num">{n(l.qty)} {t(unit ?? l.uom)}</td></tr>)}</tbody></table></div>
  );
  return (
    <>
      <Crumbs href={`/stock/${item.id}`} label={item.name} here={lot.no} />
      <article className="sheet">
        <div className="sheet-top"><DocTitle kind="stock" type={t("Batch of {item}", { item: item.name })} no={lot.no} />{lot.expiresOn && lot.expiresOn < isoDate(new Date()) && <Status value="expired" />}</div>
        <dl className="facts" style={{ marginBottom: 0 }}>
          <div><dt>{t("Arrived")}</dt><dd>{date(lot.createdAt)}</dd></div>
          <div><dt>{t("Came from")}</dt><dd>{source ? <Link href={`/purchasing/${source.id}`}>{source.name}, {source.no}</Link> : lot.docNo === "OPENING" ? t("Opening stock") : lot.docNo}</dd></div>
          {lot.supplierBatch && <div><dt>{t("Supplier batch")}</dt><dd>{lot.supplierBatch}</dd></div>}
          {lot.expiresOn && <div><dt>{t("Expires on")}</dt><dd>{date(lot.expiresOn)}</dd></div>}
          <div><dt>{t("Still in stock")}</dt>{places.length ? places.map((p) => <dd key={p.name}>{n(p.qty)} {t(item.uom)}, {p.name}</dd>) : <dd>{t("Used up")}</dd>}</div>
        </dl>
      </article>
      {trace.from.length > 0 && <section><h2>{t("Made from these batches")}</h2>{table(trace.from)}</section>}
      {trace.into.length > 0 && <section><h2>{t("Went into these batches")}</h2>{table(trace.into, item.uom)}</section>}
      <section><h2>{t("Delivered to customers")}</h2>
        {trace.out.length === 0 ? <Empty>{t("Nothing from this batch has been delivered directly.")}</Empty> : (
          <div className="scroll"><table><thead><tr><th>{t("Customer")}</th><th>{t("Order")}</th><th>{t("Delivery")}</th><th className="num">{t("Quantity")}</th></tr></thead>
            <tbody>{trace.out.map((d) => <tr key={d.no}><td>{d.customer}</td><td><Slip kind="sales" no={d.orderNo} href={`/sales/${d.orderId}`} /></td><td>{d.no}</td><td className="num">{n(d.qty)} {t(item.uom)}</td></tr>)}</tbody></table></div>
        )}
      </section>
    </>
  );
}
