import { asc, eq, inArray } from "drizzle-orm";
import { CalendarClock } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { receive, reschedule, returnGoods } from "@/app/actions";
import { ActionForm, PieceForm, ReturnForm, StepButton } from "@/components/forms";
import { Chain, Crumbs, DocTitle, History, Slip, Status, Steps } from "@/components/ui";
import { getDb, invoices, items, lots, parties, purchaseLines, purchaseOrders, receiptLines, receipts, salesOrders, users, warehouses } from "@/db";
import { isoDate } from "@/lib/format";
import { getI18n } from "@/lib/i18n/server";
import { toId } from "@/lib/params";
import { can } from "@/lib/permissions";
import { currentUser } from "@/lib/session";
import { openOn } from "@/services/money";

export default async function Purchase({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  const { t, n, cash, date, percent } = await getI18n();
  const id = toId((await params).id);
  const db = getDb();
  const [row] = await db.select({ p: purchaseOrders, supplier: parties, so: salesOrders, by: users.name, site: warehouses }).from(purchaseOrders)
    .innerJoin(parties, eq(parties.id, purchaseOrders.supplierId)).innerJoin(users, eq(users.id, purchaseOrders.createdBy)).innerJoin(warehouses, eq(warehouses.id, purchaseOrders.warehouseId))
    .leftJoin(salesOrders, eq(salesOrders.id, purchaseOrders.salesOrderId)).where(eq(purchaseOrders.id, id));
  if (!row) notFound();
  const { p, supplier, so, by, site } = row;
  const [lines, bills, trips] = await Promise.all([
    db.select({ l: purchaseLines, i: items }).from(purchaseLines).innerJoin(items, eq(items.id, purchaseLines.itemId)).where(eq(purchaseLines.orderId, id)).orderBy(asc(purchaseLines.id)),
    db.select().from(invoices).where(eq(invoices.purchaseOrderId, id)).orderBy(asc(invoices.id)),
    db.select().from(receipts).where(eq(receipts.orderId, id)).orderBy(asc(receipts.id)),
  ]);
  const arrived = trips.length ? await db.select({ r: receiptLines, lot: lots }).from(receiptLines).innerJoin(lots, eq(lots.id, receiptLines.lotId)).where(inArray(receiptLines.receiptId, trips.map((r) => r.id))).orderBy(asc(receiptLines.id)) : [];
  const seen = lines.reduce((s, { l }) => s + l.received, 0);
  const live = p.status === "draft" || p.status === "approved";
  const today = isoDate(new Date());
  return (
    <>
      <Crumbs href="/purchasing" label={t("Purchase orders")} here={p.no} />
      <div className="cols">
        <div>
          <article className="sheet">
            <div className="sheet-top"><DocTitle kind="purchase" type={t("Purchase order")} no={p.no} /><Status value={p.status === "draft" ? "pending" : p.status === "approved" && seen > 0 ? "partlyReceived" : p.status} as={p.status === "draft" ? t("Needs approval") : undefined} /></div>
            {p.status !== "cancelled" && <Steps names={[t("Created"), t("Approved"), t("Received")]} done={{ draft: 1, approved: 2, received: 3 }[p.status]} />}
            <dl className="facts">
              <div><dt>{t("Supplier")}</dt><dd><Link href={`/contacts/${supplier.id}`}>{supplier.name}</Link></dd><dd className="muted small">{supplier.city}, {supplier.phone}</dd></div>
              <div><dt>{t("Created")}</dt><dd>{date(p.createdAt)}</dd><dd className="muted small">{by}</dd></div>
              <div><dt>{t("Expected arrival")}</dt><dd className={live && p.expectedOn < today ? "alert" : undefined}>{date(p.expectedOn)}</dd></div>
              <div><dt>{t("Deliver to")}</dt><dd>{site.name}</dd></div>
            </dl>
            <div className="scroll"><table>
              <thead><tr><th>{t("Item")}</th><th className="num">{t("Ordered")}</th><th className="num">{t("Received")}</th><th className="num">{t("Price each")}</th><th className="num">{t("Amount")}</th></tr></thead>
              <tbody>{lines.map(({ l, i }) => <tr key={l.id}><td>{i.name}<small>{t("VAT {rate}", { rate: percent(l.vatRate) })}</small></td><td className="num">{n(l.qty)} {t(i.uom)}</td><td className="num">{n(l.received)}</td><td className="num">{cash(l.unitPrice, p.currency)}</td><td className="num">{cash(l.qty * l.unitPrice, p.currency)}</td></tr>)}</tbody>
              <tfoot>
                {p.vat > 0 && <><tr><td colSpan={4}>{t("Before VAT")}</td><td className="num">{cash(p.net, p.currency)}</td></tr><tr><td colSpan={4}>{t("VAT")}</td><td className="num">{cash(p.vat, p.currency)}</td></tr></>}
                <tr><td colSpan={4}>{t("Total")}</td><td className="num">{cash(p.total, p.currency)}</td></tr>
              </tfoot>
            </table></div>
            <div className="acts">
              {p.status === "draft" && can(user, "purchasing.approve") && p.createdBy !== user.id && <StepButton name="approvePurchase" id={id} label={t("Approve order")} />}
              {p.status === "draft" && can(user, "purchasing.write") && <StepButton name="cancelPurchase" id={id} label={t("Cancel order")} quiet />}
              {p.status === "approved" && seen > 0 && can(user, "purchasing.write") && <StepButton name="closePurchase" id={id} label={t("Close without the rest")} quiet />}
            </div>
            {live && can(user, "purchasing.write") && (
              <details style={{ marginTop: ".5rem" }}><summary><CalendarClock size={16} aria-hidden />{t("Change the arrival date")}</summary>
                <ActionForm action={reschedule} label={t("Save date")} className="row" keep><input type="hidden" name="id" value={id} /><label className="field"><span>{t("Expected arrival")}</span><input type="date" name="expected" required min={today} defaultValue={p.expectedOn} /></label></ActionForm>
              </details>
            )}
          </article>
          {p.status === "approved" && can(user, "purchasing.receive") && (
            <section><h2>{t("Receive goods")}</h2>
              <PieceForm action={receive} id={id} seen={seen} icon="accept" batches label={t("Receive and bill")}
                lines={lines.filter(({ l }) => l.received < l.qty).map(({ l, i }) => ({ id: l.id, name: i.name, uom: i.uom, open: l.qty - l.received, suggest: l.qty - l.received }))} />
            </section>
          )}
          {trips.length > 0 && (
            <section><h2>{t("Receipts")}</h2>
              {trips.map((r) => {
                const bill = bills.find((b) => b.receiptId === r.id);
                return (
                  <div className="trip" key={r.id}>
                    <div className="trip-top"><strong>{r.no}</strong><span className="muted">{date(r.createdAt)}</span>{bill && <Slip kind="money" no={bill.no} />}</div>
                    {arrived.filter((a) => a.r.receiptId === r.id).map(({ r: a, lot }) => {
                      const item = lines.find(({ l }) => l.id === a.purchaseLineId)!.i;
                      return <div key={a.id}><p className="small">{n(a.qty)} {t(item.uom)}, {item.name}, <Link href={`/stock/batches/${lot.id}`}>{lot.no}</Link>{a.returned > 0 && <span className="muted">, {t("{n} sent back", { n: a.returned })}</span>}</p>
                        {can(user, "purchasing.write") && a.returned < a.qty && <ReturnForm action={returnGoods} kind="purchase" line={a.id} most={a.qty - a.returned} />}</div>;
                    })}
                  </div>
                );
              })}
            </section>
          )}
        </div>
        <div className="side">
          <Chain title={t("Connected documents")} links={[
            ...(so ? [{ kind: "sales" as const, no: so.no, href: `/sales/${so.id}`, what: t("Needed for an order promised {date}", { date: { date: so.dueDate } }), status: so.status }] : []),
            ...bills.map((b) => ({ kind: "money" as const, no: b.no, href: "/money", what: t("Bill for {amount}", { amount: { cash: b.total, currency: b.currency } }), status: openOn(b) === 0 ? "paid" : "open" })),
          ]} />
          <History docNo={p.no} />
        </div>
      </div>
    </>
  );
}
