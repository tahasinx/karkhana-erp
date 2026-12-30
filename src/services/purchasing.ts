import { m } from "@/lib/i18n/message";
import { and, asc, eq, inArray, ne } from "drizzle-orm";
import { goodsReturns, invoices, items, lots, parties, purchaseLines, purchaseOrders, receiptLines, receipts } from "@/db";
import { RuleError } from "@/lib/errors";
import { addDays, isoDate, shiftDate } from "@/lib/format";
import { price, toBase } from "@/lib/money";
import { ACC, audit, nextNo, post, require, type Ctx } from "./context";
import { creditInvoice, rateOf } from "./money";
import { checkLines, choose, withVat, type OrderLine, type Quantities } from "./sales";
import { factory, issue, receive, sum, warehouse } from "./stock";

export async function createPurchase(ctx: Ctx, input: { supplierId: number; lines: OrderLine[]; warehouseId?: number; expectedOn?: string }) {
  require(ctx, "purchasing.write");
  checkLines(input.lines);
  const [supplier] = await ctx.tx.select().from(parties).where(and(eq(parties.id, input.supplierId), eq(parties.kind, "supplier"), eq(parties.active, true)));
  if (!supplier) throw new RuleError("Choose a supplier.");
  const today = isoDate(ctx.at);
  if (input.expectedOn && input.expectedOn < today) throw new RuleError("The arrival date cannot be in the past.");
  const buyable = await ctx.tx.select({ id: items.id }).from(items)
    .where(and(inArray(items.id, input.lines.map((l) => l.itemId)), ne(items.kind, "finished"), eq(items.active, true)));
  if (buyable.length !== input.lines.length) throw new RuleError("Finished products are made here, not bought.");
  const to = input.warehouseId ? await warehouse(ctx, input.warehouseId) : await factory(ctx);
  const lines = await withVat(ctx, input.lines, supplier.chargesVat);
  const no = await nextNo(ctx, "PO");
  const [po] = await ctx.tx.insert(purchaseOrders).values({
    no, supplierId: supplier.id, warehouseId: to.id, currency: supplier.currency, rate: await rateOf(ctx, supplier.currency), ...price(lines),
    expectedOn: input.expectedOn ?? shiftDate(today, supplier.leadDays), createdBy: ctx.user.id, createdAt: ctx.at,
  }).returning();
  await ctx.tx.insert(purchaseLines).values(lines.map((l) => ({ ...l, orderId: po!.id })));
  await audit(ctx, no, "Created the purchase order");
  return po!;
}

export async function approvePurchase(ctx: Ctx, id: number) {
  require(ctx, "purchasing.approve");
  const [po] = await ctx.tx.update(purchaseOrders).set({ status: "approved", approvedBy: ctx.user.id })
    .where(and(eq(purchaseOrders.id, id), eq(purchaseOrders.status, "draft"))).returning();
  if (!po) throw new RuleError("This purchase order is no longer waiting for approval.");
  if (po.createdBy === ctx.user.id) throw new RuleError("Someone else has to approve a purchase order you created.");
  await audit(ctx, po.no, "Approved the purchase order");
}

export async function cancelPurchase(ctx: Ctx, id: number) {
  require(ctx, "purchasing.write");
  const [po] = await ctx.tx.update(purchaseOrders).set({ status: "cancelled" })
    .where(and(eq(purchaseOrders.id, id), eq(purchaseOrders.status, "draft"))).returning();
  if (!po) throw new RuleError("Only a purchase order that is waiting for approval can be cancelled.");
  await audit(ctx, po.no, "Cancelled the purchase order");
}

/** Records a new date from the supplier. Plans made from now on use it. */
export async function reschedule(ctx: Ctx, id: number, expectedOn: string) {
  require(ctx, "purchasing.write");
  if (expectedOn < isoDate(ctx.at)) throw new RuleError("The arrival date cannot be in the past.");
  const [po] = await ctx.tx.update(purchaseOrders).set({ expectedOn })
    .where(and(eq(purchaseOrders.id, id), inArray(purchaseOrders.status, ["draft", "approved"]))).returning();
  if (!po) throw new RuleError("This purchase order is already closed.");
  await audit(ctx, po.no, m("Changed the arrival date to {date}", { date: { date: expectedOn } }));
}

export type BatchInfo = Map<number, { supplierBatch?: string; expiresOn?: string }>;

/** Receives all or part of an order. Each line becomes a batch, and the supplier's bill covers what arrived. */
export async function receivePurchase(ctx: Ctx, id: number, wanted?: Quantities, seen?: number, batches: BatchInfo = new Map()) {
  require(ctx, "purchasing.receive");
  const [po] = await ctx.tx.select().from(purchaseOrders).where(eq(purchaseOrders.id, id)).for("update");
  if (po?.status !== "approved") throw new RuleError("Only an approved purchase order can be received.");
  const lines = await ctx.tx.select().from(purchaseLines).where(eq(purchaseLines.orderId, id)).orderBy(asc(purchaseLines.id));
  if (seen !== undefined && seen !== lines.reduce((s, l) => s + l.received, 0)) throw new RuleError("Something was received since you opened this page. Reload to see the latest numbers.");
  const chosen = choose(lines, (l) => l.received, wanted);
  const today = isoDate(ctx.at);
  if ([...batches.values()].some((b) => b.expiresOn && b.expiresOn < today)) throw new RuleError("One of the batches has already expired. Do not accept it.");
  const [supplier] = await ctx.tx.select().from(parties).where(eq(parties.id, po.supplierId));

  const rate = await rateOf(ctx, po.currency);
  const amounts = price(chosen.map(({ line, qty }) => ({ ...line, qty })));
  const net = toBase(amounts.net, rate), vat = toBase(amounts.vat, rate);
  // Convert each line, then let the last one absorb the rounding so stock equals the ledger entry.
  let given = 0;
  const arrivals = chosen.map(({ line, qty }, i) => {
    const value = i === chosen.length - 1 ? net - given : toBase(qty * line.unitPrice, rate);
    given += value;
    return { itemId: line.itemId, qty, value, ...batches.get(line.id) };
  });
  const no = await nextNo(ctx, "GRN");
  const lotIds = await receive(ctx, arrivals, po.warehouseId, no, m("Received from {name} for {order}", { name: supplier!.name, order: po.no }));
  const [receipt] = await ctx.tx.insert(receipts).values({ no, orderId: id, warehouseId: po.warehouseId, createdAt: ctx.at }).returning();
  for (const [i, { line, qty }] of chosen.entries()) {
    await ctx.tx.insert(receiptLines).values({ receiptId: receipt!.id, purchaseLineId: line.id, lotId: lotIds[i]!, qty });
    await ctx.tx.update(purchaseLines).set({ received: line.received + qty }).where(eq(purchaseLines.id, line.id));
    line.received += qty;
  }
  const complete = lines.every((l) => l.received === l.qty);
  if (complete) await ctx.tx.update(purchaseOrders).set({ status: "received", receivedAt: ctx.at }).where(eq(purchaseOrders.id, id));
  const billNo = await nextNo(ctx, "BILL");
  await ctx.tx.insert(invoices).values({
    no: billNo, kind: "payable", partyId: supplier!.id, purchaseOrderId: id, receiptId: receipt!.id, currency: po.currency, rate, ...amounts, baseTotal: net + vat,
    dueDate: isoDate(addDays(ctx.at, supplier!.termsDays)), createdAt: ctx.at,
  });
  await post(ctx, no, m("Materials from {name}", { name: supplier!.name }), [
    { account: ACC.stock, debit: net }, { account: ACC.vatIn, debit: vat }, { account: ACC.payable, credit: net + vat },
  ]);
  await audit(ctx, po.no, m(complete ? "Received the last of the order on {no}, billed as {bill}" : "Received part of the order on {no}, billed as {bill}", { no, bill: billNo }));
}

/** Ends an order whose remaining goods will not arrive. */
export async function closePurchase(ctx: Ctx, id: number) {
  require(ctx, "purchasing.write");
  const [any] = await ctx.tx.select({ id: receipts.id }).from(receipts).where(eq(receipts.orderId, id)).limit(1);
  if (!any) throw new RuleError("Nothing has been received yet.");
  const [po] = await ctx.tx.update(purchaseOrders).set({ status: "received", receivedAt: ctx.at })
    .where(and(eq(purchaseOrders.id, id), eq(purchaseOrders.status, "approved"))).returning();
  if (!po) throw new RuleError("This purchase order is already closed.");
  await audit(ctx, po.no, "Closed the order without receiving the rest");
}

/**
 * Sends goods from one batch back to the supplier, who credits the price we paid.
 * Stock leaves at average cost, so any gap between the two is booked as a price difference.
 */
export async function returnPurchase(ctx: Ctx, input: { receiptLineId: number; qty: number; reason: string }) {
  require(ctx, "purchasing.write");
  const [row] = await ctx.tx.select({ rl: receiptLines, r: receipts, pl: purchaseLines, po: purchaseOrders, item: items, lot: lots }).from(receiptLines)
    .innerJoin(receipts, eq(receipts.id, receiptLines.receiptId)).innerJoin(purchaseLines, eq(purchaseLines.id, receiptLines.purchaseLineId))
    .innerJoin(purchaseOrders, eq(purchaseOrders.id, receipts.orderId)).innerJoin(items, eq(items.id, purchaseLines.itemId)).innerJoin(lots, eq(lots.id, receiptLines.lotId))
    .where(eq(receiptLines.id, input.receiptLineId)).for("update", { of: receiptLines });
  if (!row) throw new RuleError("That receipt no longer exists.");
  const { rl, r, pl, po, item, lot } = row;
  if (input.qty > rl.qty - rl.returned) throw new RuleError(m("Only {n} from this receipt can still go back.", { n: rl.qty - rl.returned }));
  const [bill] = await ctx.tx.select().from(invoices).where(eq(invoices.receiptId, r.id));
  const at = (qty: number) => price([{ qty, unitPrice: pl.unitPrice, vatRate: pl.vatRate }]);
  const before = at(rl.returned), after = at(rl.returned + input.qty);
  const net = after.net - before.net, vat = after.vat - before.vat;
  const no = await nextNo(ctx, "RTS");
  const cost = sum(await issue(ctx, [{ itemId: item.id, qty: input.qty }], await warehouse(ctx, r.warehouseId), no, m("Sent back from {no}: {reason}", { no: lot.no, reason: input.reason }), lot.id));
  const { cleared, refundBase } = await creditInvoice(ctx, bill!.id, net + vat);
  const baseNet = toBase(net, bill!.rate), baseVat = toBase(vat, bill!.rate);
  await ctx.tx.update(receiptLines).set({ returned: rl.returned + input.qty }).where(eq(receiptLines.id, rl.id));
  await ctx.tx.insert(goodsReturns).values({ no, receiptLineId: rl.id, qty: input.qty, restocked: false, reason: input.reason, credit: net + vat, baseNet, createdAt: ctx.at });
  await post(ctx, no, m("Return of {item} to supplier", { item: item.name }), [
    { account: ACC.payable, debit: cleared }, { account: ACC.cash, debit: refundBase },
    { account: ACC.exchange, debit: baseNet + baseVat - cleared - refundBase },
    { account: ACC.vatIn, credit: baseVat }, { account: ACC.stock, credit: cost }, { account: ACC.priceDifference, credit: baseNet - cost },
  ]);
  await audit(ctx, po.no, m("Sent back {n} × {item} on {no}, credited {credit}", { n: input.qty, item: item.name, no, credit: { cash: net + vat, currency: po.currency } }));
  return no;
}
