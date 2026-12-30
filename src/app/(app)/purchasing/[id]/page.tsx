import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { StepButton } from "@/components/forms";
import { Chain, Crumbs, DocTitle, History, Status, Steps } from "@/components/ui";
import { getDb, invoices, items, parties, purchaseLines, purchaseOrders, salesOrders, users } from "@/db";
import { count, showDate, taka } from "@/lib/format";
import { can } from "@/lib/permissions";
import { currentUser } from "@/lib/session";
import { historyOf } from "@/services/queries";

export default async function Purchase({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  const id = Number((await params).id);
  const db = getDb();
  const [row] = Number.isSafeInteger(id) && id < 2 ** 31 ? await db.select({ p: purchaseOrders, supplier: parties, so: salesOrders, by: users.name }).from(purchaseOrders)
    .innerJoin(parties, eq(parties.id, purchaseOrders.supplierId)).innerJoin(users, eq(users.id, purchaseOrders.createdBy))
    .leftJoin(salesOrders, eq(salesOrders.id, purchaseOrders.salesOrderId)).where(eq(purchaseOrders.id, id)) : [];
  if (!row) notFound();
  const { p, supplier, so, by } = row;
  const lines = await db.select({ l: purchaseLines, i: items }).from(purchaseLines).innerJoin(items, eq(items.id, purchaseLines.itemId)).where(eq(purchaseLines.orderId, id));
  const [bill] = await db.select().from(invoices).where(eq(invoices.purchaseOrderId, id));
  return (
    <>
      <Crumbs href="/purchasing" label="Purchase orders" here={p.no} />
      <div className="cols">
      <article className="sheet">
        <div className="sheet-top"><DocTitle kind="purchase" type="Purchase order" no={p.no} /><Status value={p.status === "draft" ? "pending" : p.status} as={p.status === "draft" ? "Needs approval" : undefined} /></div>
        {p.status !== "cancelled" && <Steps names={["Created", "Approved", "Received"]} done={{ draft: 1, approved: 2, received: 3 }[p.status]} />}
        <dl className="facts">
          <div><dt>Supplier</dt><dd>{supplier.name}</dd><dd className="muted small">{supplier.city}, {supplier.phone}</dd></div>
          <div><dt>Created</dt><dd>{showDate(p.createdAt)} by {by}</dd></div>
          {p.receivedAt && <div><dt>Received</dt><dd>{showDate(p.receivedAt)}</dd></div>}
        </dl>
        <div className="scroll"><table>
          <thead><tr><th>Item</th><th className="num">Quantity</th><th className="num">Price each</th><th className="num">Amount</th></tr></thead>
          <tbody>{lines.map(({ l, i }) => <tr key={l.id}><td>{i.name}</td><td className="num">{count(l.qty)} {i.uom}</td><td className="num">{taka(l.unitPrice)}</td><td className="num">{taka(l.qty * l.unitPrice)}</td></tr>)}</tbody>
          <tfoot><tr><td colSpan={3}>Total</td><td className="num">{taka(p.total)}</td></tr></tfoot>
        </table></div>
        <div className="acts">
          {p.status === "draft" && can(user, "purchasing.approve") && p.createdBy !== user.id && <StepButton name="approvePurchase" id={id} label="Approve order" />}
          {p.status === "draft" && can(user, "purchasing.write") && <StepButton name="cancelPurchase" id={id} label="Cancel order" quiet />}
          {p.status === "approved" && can(user, "purchasing.receive") && <StepButton name="receivePurchase" id={id} label="Receive goods" />}
        </div>
      </article>
      <div className="side">
      <Chain title="Connected papers" links={[
        ...(so ? [{ kind: "sales" as const, no: so.no, href: `/sales/${so.id}`, what: `Needed for an order promised ${showDate(so.dueDate)}`, status: so.status }] : []),
        ...(bill ? [{ kind: "money" as const, no: bill.no, href: "/money", what: `Bill for ${taka(bill.total)}`, status: bill.paid === bill.total ? "paid" : "open" }] : []),
      ]} />
      <History rows={await historyOf(p.no)} />
      </div>
      </div>
    </>
  );
}
