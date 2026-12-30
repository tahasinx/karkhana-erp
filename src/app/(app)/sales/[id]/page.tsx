import { asc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { StepButton } from "@/components/forms";
import { Chain, Crumbs, DocTitle, History, Status, Steps } from "@/components/ui";
import { getDb, invoices, items, parties, purchaseOrders, salesLines, salesOrders, workOrders } from "@/db";
import { count, showDate, taka } from "@/lib/format";
import { can } from "@/lib/permissions";
import { currentUser } from "@/lib/session";
import { historyOf } from "@/services/queries";

export default async function Sale({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  const id = Number((await params).id);
  const db = getDb();
  const [row] = Number.isSafeInteger(id) && id < 2 ** 31 ? await db.select({ o: salesOrders, customer: parties }).from(salesOrders)
    .innerJoin(parties, eq(parties.id, salesOrders.customerId)).where(eq(salesOrders.id, id)) : [];
  if (!row) notFound();
  const { o, customer } = row;
  const [lines, work, buys, inv, history] = await Promise.all([
    db.select({ l: salesLines, i: items }).from(salesLines).innerJoin(items, eq(items.id, salesLines.itemId)).where(eq(salesLines.orderId, id)),
    db.select({ w: workOrders, name: items.name }).from(workOrders).innerJoin(items, eq(items.id, workOrders.productId)).where(eq(workOrders.salesOrderId, id)).orderBy(asc(workOrders.id)),
    db.select({ p: purchaseOrders, name: parties.name }).from(purchaseOrders).innerJoin(parties, eq(parties.id, purchaseOrders.supplierId)).where(eq(purchaseOrders.salesOrderId, id)).orderBy(asc(purchaseOrders.id)),
    db.select().from(invoices).where(eq(invoices.salesOrderId, id)), historyOf(o.no),
  ]);
  const enough = lines.every(({ l, i }) => i.qtyOnHand >= l.qty);
  const margin = o.cogs !== null && can(user, "money.read");
  return (
    <>
      <Crumbs href="/sales" label="Sales orders" here={o.no} />
      <div className="cols">
      <article className="sheet">
        <div className="sheet-top"><DocTitle kind="sales" type="Sales order" no={o.no} /><Status value={o.status} /></div>
        {o.status !== "cancelled" && <Steps names={["Drafted", "Confirmed", "Planned", "Delivered"]} done={o.status === "delivered" ? 4 : o.status === "draft" ? 1 : o.plannedAt ? 3 : 2} />}
        <dl className="facts">
          <div><dt>Customer</dt><dd>{customer.name}</dd><dd className="muted small">{customer.city}, {customer.phone}</dd></div>
          <div><dt>Ordered</dt><dd>{showDate(o.createdAt)}</dd></div>
          <div><dt>Promised</dt><dd>{showDate(o.dueDate)}</dd></div>
          <div><dt>Payment terms</dt><dd>{customer.termsDays} days</dd></div>
        </dl>
        <div className="scroll"><table>
          <thead><tr><th>Item</th><th className="num">Quantity</th>{o.status === "confirmed" && <th className="num">In stock</th>}<th className="num">Price each</th><th className="num">Amount</th></tr></thead>
          <tbody>{lines.map(({ l, i }) => (
            <tr key={l.id}><td>{i.name}</td><td className="num">{count(l.qty)}</td>{o.status === "confirmed" && <td className={`num ${i.qtyOnHand < l.qty ? "alert" : ""}`}>{count(i.qtyOnHand)}</td>}
              <td className="num">{taka(l.unitPrice)}</td><td className="num">{taka(l.qty * l.unitPrice)}</td></tr>
          ))}</tbody>
          <tfoot>
            <tr><td colSpan={o.status === "confirmed" ? 4 : 3}>Total</td><td className="num">{taka(o.total)}</td></tr>
            {margin && <tr><td colSpan={3}>Gross profit</td><td className="num">{taka(o.total - o.cogs!)}, {Math.round((100 * (o.total - o.cogs!)) / o.total)}%</td></tr>}
          </tfoot>
        </table></div>
        <div className="acts">
          {o.status === "draft" && can(user, "sales.write") && <><StepButton name="confirmSale" id={id} label="Confirm order" /><StepButton name="cancelSale" id={id} label="Cancel order" quiet /></>}
          {o.status === "confirmed" && !o.plannedAt && can(user, "production.write") && <StepButton name="planSale" id={id} label="Plan production and purchasing" quiet={enough} />}
          {o.status === "confirmed" && can(user, "sales.deliver") && <StepButton name="deliverSale" id={id} label="Deliver and invoice" quiet={!enough} />}
        </div>
      </article>
      <div className="side">
      <Chain title="What this order set in motion" links={[
        ...buys.map(({ p, name }) => ({ kind: "purchase" as const, no: p.no, href: `/purchasing/${p.id}`, what: `Buy from ${name}, ${taka(p.total)}`, status: p.status })),
        ...work.map(({ w, name }) => ({ kind: "work" as const, no: w.no, href: `/production/${w.id}`, what: `Make ${count(w.qty)} × ${name}`, status: w.status })),
        ...inv.map((i) => ({ kind: "money" as const, no: i.no, href: "/money", what: `Invoice for ${taka(i.total)}`, status: i.paid === i.total ? "paid" : "open" })),
      ]} />
      <History rows={history} />
      </div>
      </div>
    </>
  );
}
