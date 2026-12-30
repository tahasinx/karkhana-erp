import { asc, eq, inArray } from "drizzle-orm";
import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { deliver, returnGoods } from "@/app/actions";
import { PieceForm, ReturnForm, StepButton } from "@/components/forms";
import { Chain, Crumbs, DocTitle, History, Slip, Status, Steps } from "@/components/ui";
import { deliveries, deliveryLines, getDb, goodsReturns, invoices, items, parties, purchaseOrders, salesLines, salesOrders, warehouses, workOrders } from "@/db";
import { isoDate } from "@/lib/format";
import { getI18n } from "@/lib/i18n/server";
import { toBase } from "@/lib/money";
import { toId } from "@/lib/params";
import { can } from "@/lib/permissions";
import { currentUser } from "@/lib/session";
import { openOn } from "@/services/money";
import { stockByWarehouse } from "@/services/queries";

export default async function Sale({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  const { t, n, cash, date, percent } = await getI18n();
  const id = toId((await params).id);
  const db = getDb();
  const [row] = await db.select({ o: salesOrders, customer: parties, site: warehouses }).from(salesOrders)
    .innerJoin(parties, eq(parties.id, salesOrders.customerId)).innerJoin(warehouses, eq(warehouses.id, salesOrders.warehouseId)).where(eq(salesOrders.id, id));
  if (!row) notFound();
  const { o, customer, site } = row;
  const [lines, work, buys, bills, trips, stock] = await Promise.all([
    db.select({ l: salesLines, i: items }).from(salesLines).innerJoin(items, eq(items.id, salesLines.itemId)).where(eq(salesLines.orderId, id)).orderBy(asc(salesLines.id)),
    db.select({ w: workOrders, name: items.name }).from(workOrders).innerJoin(items, eq(items.id, workOrders.productId)).where(eq(workOrders.salesOrderId, id)).orderBy(asc(workOrders.id)),
    db.select({ p: purchaseOrders, name: parties.name }).from(purchaseOrders).innerJoin(parties, eq(parties.id, purchaseOrders.supplierId)).where(eq(purchaseOrders.salesOrderId, id)).orderBy(asc(purchaseOrders.id)),
    db.select().from(invoices).where(eq(invoices.salesOrderId, id)).orderBy(asc(invoices.id)),
    db.select().from(deliveries).where(eq(deliveries.orderId, id)).orderBy(asc(deliveries.id)),
    stockByWarehouse(isoDate(new Date())),
  ]);
  const shipped = trips.length ? await db.select().from(deliveryLines).where(inArray(deliveryLines.deliveryId, trips.map((d) => d.id))).orderBy(asc(deliveryLines.id)) : [];
  const returned = shipped.length ? await db.select({ base: goodsReturns.baseNet }).from(goodsReturns).where(inArray(goodsReturns.deliveryLineId, shipped.map((s) => s.id))) : [];

  const here = (itemId: number) => stock.find((s) => s.itemId === itemId && s.warehouseId === site.id)?.usable ?? 0;
  const away = (itemId: number) => stock.filter((s) => s.itemId === itemId && s.warehouseId !== site.id).reduce((sum, s) => sum + s.usable, 0);
  const active = o.status === "confirmed";
  const seen = lines.reduce((sum, { l }) => sum + l.delivered, 0);
  const open = lines.filter(({ l }) => l.delivered < l.qty);
  const enough = open.every(({ l, i }) => here(i.id) >= l.qty - l.delivered);
  const movable = active && open.some(({ l, i }) => here(i.id) < l.qty - l.delivered && away(i.id) > 0);
  const revenue = bills.reduce((sum, b) => sum + toBase(b.net, b.rate), 0) - returned.reduce((sum, r) => sum + r.base, 0);
  const columns = active ? 6 : 5;

  return (
    <>
      <Crumbs href="/sales" label={t("Sales orders")} here={o.no} />
      <div className="cols">
        <div>
          <article className="sheet">
            <div className="sheet-top"><DocTitle kind="sales" type={t("Sales order")} no={o.no} /><Status value={active && seen > 0 ? "partly" : o.status} /></div>
            {o.status !== "cancelled" && <Steps names={[t("Drafted"), t("Confirmed"), t("Planned"), t("Delivered")]} done={o.status === "delivered" ? 4 : o.status === "draft" ? 1 : o.plannedAt ? 3 : 2} />}
            {active && o.readyOn && o.readyOn > o.dueDate && <p className="warn"><TriangleAlert size={16} aria-hidden />{t("The promise is at risk. Planning expects the goods on {ready}, after the promised {due}.", { ready: { date: o.readyOn }, due: { date: o.dueDate } })}</p>}
            <dl className="facts">
              <div><dt>{t("Customer")}</dt><dd><Link href={`/contacts/${customer.id}`}>{customer.name}</Link></dd><dd className="muted small">{customer.city}, {customer.phone}</dd></div>
              <div><dt>{t("Ordered")}</dt><dd>{date(o.createdAt)}</dd></div>
              <div><dt>{t("Promised")}</dt><dd>{date(o.dueDate)}</dd></div>
              {active && o.readyOn && <div><dt>{t("Can be ready")}</dt><dd>{date(o.readyOn)}</dd></div>}
              <div><dt>{t("Ships from")}</dt><dd>{site.name}</dd></div>
              <div><dt>{t("Payment terms")}</dt><dd>{t("{n} days", { n: customer.termsDays })}</dd></div>
            </dl>
            <div className="scroll"><table>
              <thead><tr><th>{t("Item")}</th><th className="num">{t("Ordered")}</th><th className="num">{t("Delivered")}</th>{active && <th className="num">{t("In stock")}</th>}<th className="num">{t("Price each")}</th><th className="num">{t("Amount")}</th></tr></thead>
              <tbody>{lines.map(({ l, i }) => (
                <tr key={l.id}><td>{i.name}<small>{t("VAT {rate}", { rate: percent(l.vatRate) })}</small></td><td className="num">{n(l.qty)}</td><td className="num">{n(l.delivered)}</td>
                  {active && <td className={`num ${here(i.id) < l.qty - l.delivered ? "alert" : ""}`}>{n(here(i.id))}</td>}
                  <td className="num">{cash(l.unitPrice, o.currency)}</td><td className="num">{cash(l.qty * l.unitPrice, o.currency)}</td></tr>
              ))}</tbody>
              <tfoot>
                {o.vat > 0 && <><tr><td colSpan={columns - 1}>{t("Before VAT")}</td><td className="num">{cash(o.net, o.currency)}</td></tr><tr><td colSpan={columns - 1}>{t("VAT")}</td><td className="num">{cash(o.vat, o.currency)}</td></tr></>}
                <tr><td colSpan={columns - 1}>{t("Total")}{o.currency !== "BDT" && <small>{t("1 {currency} = {rate} at the time of order", { currency: o.currency, rate: { cash: Math.round(o.rate / 10_000), currency: "BDT" } })}</small>}</td><td className="num">{cash(o.total, o.currency)}</td></tr>
                {can(user, "money.read") && revenue > 0 && <tr><td colSpan={columns - 1}>{t("Gross profit so far")}</td><td className="num">{cash(revenue - o.cogs)}<small>{percent(Math.round((100 * (revenue - o.cogs)) / revenue) * 100)}</small></td></tr>}
              </tfoot>
            </table></div>
            <div className="acts">
              {o.status === "draft" && can(user, "sales.write") && <><StepButton name="confirmSale" id={id} label={t("Confirm order")} /><StepButton name="cancelSale" id={id} label={t("Cancel order")} quiet /></>}
              {active && can(user, "production.write") && <StepButton name="planSale" id={id} label={t(o.plannedAt ? "Plan again" : "Plan production and purchasing")} quiet={enough || !!o.plannedAt} />}
              {active && seen > 0 && can(user, "sales.write") && <StepButton name="closeSale" id={id} label={t("Close without the rest")} quiet />}
            </div>
            {movable && <p className="small muted" style={{ marginTop: "1rem" }}>{t("Some of these goods are in another warehouse.")} <Link href="/stock#move">{t("Move stock")}</Link></p>}
          </article>
          {active && can(user, "sales.deliver") && (
            <section><h2>{t("Deliver goods")}</h2>
              <PieceForm action={deliver} id={id} seen={seen} icon="send" label={t("Deliver and invoice")}
                lines={open.map(({ l, i }) => ({ id: l.id, name: i.name, uom: i.uom, open: l.qty - l.delivered, suggest: Math.min(l.qty - l.delivered, here(i.id)) }))} />
            </section>
          )}
          {trips.length > 0 && (
            <section><h2>{t("Deliveries")}</h2>
              {trips.map((d) => {
                const bill = bills.find((b) => b.deliveryId === d.id);
                return (
                  <div className="trip" key={d.id}>
                    <div className="trip-top"><strong>{d.no}</strong><span className="muted">{date(d.createdAt)}</span>{bill && <Slip kind="money" no={bill.no} />}</div>
                    {shipped.filter((s) => s.deliveryId === d.id).map((s) => {
                      const name = lines.find(({ l }) => l.id === s.salesLineId)!.i.name;
                      return <div key={s.id}><p className="small">{n(s.qty)} × {name}{s.returned > 0 && <span className="muted">, {t("{n} came back", { n: s.returned })}</span>}</p>
                        {can(user, "sales.return") && s.returned < s.qty && <ReturnForm action={returnGoods} kind="sale" line={s.id} most={s.qty - s.returned} />}</div>;
                    })}
                  </div>
                );
              })}
            </section>
          )}
        </div>
        <div className="side">
          <Chain title={t("What this order set in motion")} links={[
            ...buys.map(({ p, name }) => ({ kind: "purchase" as const, no: p.no, href: `/purchasing/${p.id}`, what: t("Buy from {name}, expected {date}", { name, date: { date: p.expectedOn } }), status: p.status })),
            ...work.map(({ w, name }) => ({ kind: "work" as const, no: w.no, href: `/production/${w.id}`, what: t("Make {n} × {item}, due {date}", { n: w.qty, item: name, date: { date: w.dueOn } }), status: w.status })),
            ...bills.map((b) => ({ kind: "money" as const, no: b.no, href: "/money", what: t("Invoice for {amount}", { amount: { cash: b.total, currency: b.currency } }), status: openOn(b) === 0 ? "paid" : "open" })),
          ]} />
          <History docNo={o.no} />
        </div>
      </div>
    </>
  );
}
