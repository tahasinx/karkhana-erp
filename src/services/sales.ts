import { m } from "@/lib/i18n/message";
import { and, asc, eq, gt, inArray, ne, sql } from "drizzle-orm";
import {
  bomLines, deliveries, deliveryLines, goodsReturns, invoices, items, parties, purchaseLines, purchaseOrders, salesLines, salesOrders, stockLevels, lots, workOrders,
} from "@/db";
import { RuleError } from "@/lib/errors";
import { addDays, isoDate } from "@/lib/format";
import { price, toBase } from "@/lib/money";
import { planRequirements } from "@/lib/planning";
import { ACC, audit, nextNo, post, require, type Ctx } from "./context";
import { creditInvoice, rateOf } from "./money";
import { factory, issue, receive, shippedLots, sum, warehouse } from "./stock";

export type OrderLine = { itemId: number; qty: number; unitPrice: number };
/** How much of each order line to move. Lines left out are not touched. */
export type Quantities = Map<number, number>;

export function checkLines(lines: OrderLine[]) {
  if (lines.length === 0) throw new RuleError("Add at least one item.");
  if (new Set(lines.map((l) => l.itemId)).size !== lines.length) throw new RuleError("Each item can appear only once. Change its quantity instead.");
}
/** Adds each item's VAT rate, or none when the other party is outside the VAT system. */
export async function withVat({ tx }: Ctx, lines: OrderLine[], charges: boolean) {
  const rates = new Map((await tx.select({ id: items.id, rate: items.vatRate }).from(items)).map((i) => [i.id, i.rate]));
  return lines.map((l) => ({ ...l, vatRate: charges ? rates.get(l.itemId) ?? 0 : 0 }));
}

export async function createSale(ctx: Ctx, input: { customerId: number; dueDate: string; lines: OrderLine[]; warehouseId?: number }) {
  require(ctx, "sales.write");
  checkLines(input.lines);
  const [customer] = await ctx.tx.select().from(parties).where(and(eq(parties.id, input.customerId), eq(parties.kind, "customer"), eq(parties.active, true)));
  if (!customer) throw new RuleError("Choose a customer.");
  const sellable = await ctx.tx.select({ id: items.id }).from(items)
    .where(and(inArray(items.id, input.lines.map((l) => l.itemId)), eq(items.kind, "finished"), eq(items.active, true)));
  if (sellable.length !== input.lines.length) throw new RuleError("Only finished products can be sold.");
  const from = input.warehouseId ? await warehouse(ctx, input.warehouseId) : await factory(ctx);
  const lines = await withVat(ctx, input.lines, customer.chargesVat);
  const no = await nextNo(ctx, "SO");
  const [order] = await ctx.tx.insert(salesOrders).values({
    no, customerId: customer.id, warehouseId: from.id, dueDate: input.dueDate, currency: customer.currency, rate: await rateOf(ctx, customer.currency),
    ...price(lines), createdBy: ctx.user.id, createdAt: ctx.at,
  }).returning();
  await ctx.tx.insert(salesLines).values(lines.map((l) => ({ ...l, orderId: order!.id })));
  await audit(ctx, no, "Created the sales order");
  return order!;
}

/** Moves an order from one status to another. A repeated click finds no matching row and is refused. */
async function advance(ctx: Ctx, id: number, from: "draft" | "confirmed", set: Partial<typeof salesOrders.$inferInsert>) {
  const [order] = await ctx.tx.update(salesOrders).set(set)
    .where(and(eq(salesOrders.id, id), eq(salesOrders.status, from))).returning();
  if (!order) throw new RuleError("The order has changed since you opened this page. Reload to see its current state.");
  return order;
}

export async function confirmSale(ctx: Ctx, id: number) {
  require(ctx, "sales.write");
  const order = await advance(ctx, id, "draft", { status: "confirmed" });
  await audit(ctx, order.no, "Confirmed the order");
}

export async function cancelSale(ctx: Ctx, id: number) {
  require(ctx, "sales.write");
  const order = await advance(ctx, id, "draft", { status: "cancelled" });
  await audit(ctx, order.no, "Cancelled the order");
}

/**
 * Supply and claims for every item, as seen from the factory.
 * Stock elsewhere is left to the orders that ship from there. What those orders are short of,
 * the factory has to make, so it becomes a claim here.
 */
async function supplyPicture(ctx: Ctx, orderId: number, factoryId: number, today: string) {
  const { tx } = ctx;
  const all = await tx.select().from(items);
  const bom = await tx.select().from(bomLines);
  const made = new Set(bom.map((l) => l.productId));
  const lead = new Map((await tx.select({ id: parties.id, days: parties.leadDays }).from(parties)).map((p) => [p.id, p.days]));
  const key = (itemId: number, warehouseId: number) => `${itemId}:${warehouseId}`;

  const levels = await tx.select({ itemId: lots.itemId, warehouseId: stockLevels.warehouseId, qty: sql<number>`sum(${stockLevels.qty})` }).from(stockLevels)
    .innerJoin(lots, eq(lots.id, stockLevels.lotId)).where(sql`${lots.expiresOn} is null or ${lots.expiresOn} >= ${today}`).groupBy(lots.itemId, stockLevels.warehouseId);
  const shelf = new Map(levels.map((l) => [key(l.itemId, l.warehouseId), l.qty]));
  const promised = await tx.select({ itemId: salesLines.itemId, warehouseId: salesOrders.warehouseId, qty: sql<number>`sum(${salesLines.qty} - ${salesLines.delivered})` }).from(salesLines)
    .innerJoin(salesOrders, eq(salesOrders.id, salesLines.orderId))
    .where(and(eq(salesOrders.status, "confirmed"), ne(salesOrders.id, orderId))).groupBy(salesLines.itemId, salesOrders.warehouseId);

  const claims = new Map<number, number>();
  const claim = (id: number, qty: number) => claims.set(id, (claims.get(id) ?? 0) + qty);
  for (const p of promised) {
    const k = key(p.itemId, p.warehouseId);
    if (p.warehouseId === factoryId) claim(p.itemId, p.qty);
    else {
      const have = shelf.get(k) ?? 0;
      claim(p.itemId, Math.max(0, p.qty - have));
      shelf.set(k, Math.max(0, have - p.qty));
    }
  }
  const jobs = await tx.select().from(workOrders).where(inArray(workOrders.status, ["planned", "released"]));
  for (const job of jobs.filter((j) => j.status === "planned")) {
    for (const l of bom) if (l.productId === job.productId) claim(l.componentId, l.qty * job.qty);
  }
  const arriving = await tx.select({ itemId: purchaseLines.itemId, on: purchaseOrders.expectedOn, forOrder: purchaseOrders.salesOrderId, qty: sql<number>`${purchaseLines.qty} - ${purchaseLines.received}` }).from(purchaseLines)
    .innerJoin(purchaseOrders, eq(purchaseOrders.id, purchaseLines.orderId))
    .where(and(inArray(purchaseOrders.status, ["draft", "approved"]), eq(purchaseOrders.warehouseId, factoryId)));
  const incoming = Map.groupBy([...arriving, ...jobs.map((j) => ({ itemId: j.productId, on: j.dueOn, forOrder: j.salesOrderId, qty: j.qty }))].map((x) => ({ ...x, own: x.forOrder === orderId })), (s) => s.itemId);

  return {
    all, bom, elsewhere: (itemId: number, warehouseId: number) => shelf.get(key(itemId, warehouseId)) ?? 0,
    plan: all.map((i) => ({
      id: i.id, name: i.name, made: made.has(i.id), free: (shelf.get(key(i.id, factoryId)) ?? 0) - (claims.get(i.id) ?? 0),
      incoming: incoming.get(i.id) ?? [], leadDays: made.has(i.id) ? i.makeDays : (i.supplierId ? lead.get(i.supplierId) ?? 0 : 0),
    })),
  };
}

/**
 * Creates the work orders and purchase orders a confirmed order still needs, and works out when it can be ready.
 * Running it again is safe: open documents already count as supply, so only new shortages create anything.
 */
export async function planSale(ctx: Ctx, id: number) {
  require(ctx, "production.write");
  // Two planners working at once would both claim the same free stock.
  await ctx.tx.execute(sql`select pg_advisory_xact_lock(41001)`);
  const [order] = await ctx.tx.update(salesOrders).set({ plannedAt: ctx.at })
    .where(and(eq(salesOrders.id, id), eq(salesOrders.status, "confirmed"))).returning();
  if (!order) throw new RuleError("Only a confirmed order can be planned.");

  const today = isoDate(ctx.at);
  const site = await factory(ctx);
  const { all, bom, plan, elsewhere } = await supplyPicture(ctx, id, site.id, today);
  const lines = await ctx.tx.select().from(salesLines).where(and(eq(salesLines.orderId, id), gt(salesLines.qty, salesLines.delivered)));
  const demand = lines.map((l) => ({
    itemId: l.itemId, qty: l.qty - l.delivered - (order.warehouseId === site.id ? 0 : Math.min(l.qty - l.delivered, elsewhere(l.itemId, order.warehouseId))),
  })).filter((l) => l.qty > 0);
  const { make, buy, readyOn } = planRequirements(demand, plan, bom, today, order.dueDate);
  const byId = new Map(all.map((i) => [i.id, i]));

  for (const step of make) {
    const no = await nextNo(ctx, "WO");
    await ctx.tx.insert(workOrders).values({ no, productId: step.itemId, qty: step.qty, dueOn: step.readyOn, warehouseId: site.id, salesOrderId: id, createdBy: ctx.user.id, createdAt: ctx.at });
    await audit(ctx, no, m("Planned for {order}", { order: order.no }));
  }
  for (const [supplierId, steps] of Map.groupBy(buy, (n) => byId.get(n.itemId)!.supplierId)) {
    if (!supplierId) throw new RuleError(m("{item} has no supplier. Set one, then plan again.", { item: byId.get(steps[0]!.itemId)!.name }));
    const [supplier] = await ctx.tx.select().from(parties).where(eq(parties.id, supplierId));
    const rate = await rateOf(ctx, supplier!.currency);
    const poLines = await withVat(ctx, steps.map((n) => ({ itemId: n.itemId, qty: n.qty, unitPrice: Math.max(1, Math.round((byId.get(n.itemId)!.buyPrice * 1e6) / rate)) })), supplier!.chargesVat);
    const no = await nextNo(ctx, "PO");
    const [po] = await ctx.tx.insert(purchaseOrders).values({
      no, supplierId, salesOrderId: id, warehouseId: site.id, currency: supplier!.currency, rate, ...price(poLines),
      expectedOn: steps.map((n) => n.readyOn).sort().at(-1)!, createdBy: ctx.user.id, createdAt: ctx.at,
    }).returning();
    await ctx.tx.insert(purchaseLines).values(poLines.map((l) => ({ ...l, orderId: po!.id })));
    await audit(ctx, no, m("Planned for {order}", { order: order.no }));
  }
  await ctx.tx.update(salesOrders).set({ readyOn }).where(eq(salesOrders.id, id));
  await audit(ctx, order.no, make.length + buy.length ? m("Planned: {make} to make, {buy} to buy", { make: make.length, buy: buy.length }) : "Planned: nothing more is needed");
}

/** Checks requested quantities against what is still open. No quantities means everything. */
export function choose<L extends { id: number; qty: number }>(lines: L[], done: (l: L) => number, wanted?: Quantities) {
  const known = new Set(lines.map((l) => l.id));
  if (wanted && [...wanted.keys()].some((k) => !known.has(k))) throw new RuleError("That line is not part of this document.");
  const chosen = lines.map((line) => ({ line, qty: wanted ? wanted.get(line.id) ?? 0 : line.qty - done(line) })).filter((c) => c.qty > 0);
  if (chosen.length === 0) throw new RuleError("Enter a quantity for at least one item.");
  for (const { line, qty } of chosen) {
    if (qty > line.qty - done(line)) throw new RuleError(m("Only {n} are still open on one of the lines. Reload to see the latest numbers.", { n: line.qty - done(line) }));
  }
  return chosen;
}

/** Ships all or part of an order. Goods leave, cost and revenue are booked and the invoice is raised, all or nothing. */
export async function deliverSale(ctx: Ctx, id: number, wanted?: Quantities, seen?: number) {
  require(ctx, "sales.deliver");
  const [order] = await ctx.tx.select().from(salesOrders).where(eq(salesOrders.id, id)).for("update");
  if (order?.status !== "confirmed") throw new RuleError("Only a confirmed order can be delivered. Reload to see its current state.");
  const lines = await ctx.tx.select().from(salesLines).where(eq(salesLines.orderId, id)).orderBy(asc(salesLines.id));
  // A repeated click would otherwise ship the same part again.
  if (seen !== undefined && seen !== lines.reduce((s, l) => s + l.delivered, 0)) throw new RuleError("Something was delivered since you opened this page. Reload to see the latest numbers.");
  const chosen = choose(lines, (l) => l.delivered, wanted);
  const [customer] = await ctx.tx.select().from(parties).where(eq(parties.id, order.customerId));

  const from = await warehouse(ctx, order.warehouseId);
  const no = await nextNo(ctx, "DN");
  const costs = await issue(ctx, chosen.map(({ line, qty }) => ({ itemId: line.itemId, qty })), from, no, m("Delivered to {name} for {order}", { name: customer!.name, order: order.no }));
  const [delivery] = await ctx.tx.insert(deliveries).values({ no, orderId: id, warehouseId: from.id, createdAt: ctx.at }).returning();
  for (const { line, qty } of chosen) {
    await ctx.tx.insert(deliveryLines).values({ deliveryId: delivery!.id, salesLineId: line.id, qty, cogs: costs.get(line.itemId)! });
    await ctx.tx.update(salesLines).set({ delivered: line.delivered + qty }).where(eq(salesLines.id, line.id));
    line.delivered += qty;
  }
  const cogs = sum(costs);
  const complete = lines.every((l) => l.delivered === l.qty);
  await ctx.tx.update(salesOrders).set({ cogs: order.cogs + cogs, ...(complete && { status: "delivered", deliveredAt: ctx.at }) }).where(eq(salesOrders.id, id));

  const amounts = price(chosen.map(({ line, qty }) => ({ ...line, qty })));
  const rate = await rateOf(ctx, order.currency);
  const net = toBase(amounts.net, rate), vat = toBase(amounts.vat, rate);
  const invoiceNo = await nextNo(ctx, "INV");
  await ctx.tx.insert(invoices).values({
    no: invoiceNo, kind: "receivable", partyId: customer!.id, salesOrderId: id, deliveryId: delivery!.id, currency: order.currency, rate, ...amounts, baseTotal: net + vat,
    dueDate: isoDate(addDays(ctx.at, customer!.termsDays)), createdAt: ctx.at,
  });
  await post(ctx, no, m("Sale to {name}", { name: customer!.name }), [
    { account: ACC.receivable, debit: net + vat }, { account: ACC.sales, credit: net }, { account: ACC.vatOut, credit: vat },
    { account: ACC.cogs, debit: cogs }, { account: ACC.stock, credit: cogs },
  ]);
  await audit(ctx, order.no, m(complete ? "Delivered the last of the order on {no}, invoiced as {invoice}" : "Delivered part of the order on {no}, invoiced as {invoice}", { no, invoice: invoiceNo }));
}

/** Ends an order whose remaining goods will not be delivered. */
export async function closeSale(ctx: Ctx, id: number) {
  require(ctx, "sales.write");
  const [any] = await ctx.tx.select({ id: deliveries.id }).from(deliveries).where(eq(deliveries.orderId, id)).limit(1);
  if (!any) throw new RuleError("Nothing has been delivered yet.");
  const order = await advance(ctx, id, "confirmed", { status: "delivered", deliveredAt: ctx.at });
  await audit(ctx, order.no, "Closed the order without delivering the rest");
}

/**
 * Takes goods back from a customer and credits them at the price they paid.
 * Restocked goods return to their original batches at their original cost. Damaged goods stay in cost of goods sold.
 */
export async function returnSale(ctx: Ctx, input: { deliveryLineId: number; qty: number; restock: boolean; reason: string }) {
  require(ctx, "sales.return");
  const [row] = await ctx.tx.select({ dl: deliveryLines, d: deliveries, sl: salesLines, o: salesOrders, item: items }).from(deliveryLines)
    .innerJoin(deliveries, eq(deliveries.id, deliveryLines.deliveryId)).innerJoin(salesLines, eq(salesLines.id, deliveryLines.salesLineId))
    .innerJoin(salesOrders, eq(salesOrders.id, deliveries.orderId)).innerJoin(items, eq(items.id, salesLines.itemId))
    .where(eq(deliveryLines.id, input.deliveryLineId)).for("update", { of: deliveryLines });
  if (!row) throw new RuleError("That delivery no longer exists.");
  const { dl, d, sl, o, item } = row;
  if (input.qty > dl.qty - dl.returned) throw new RuleError(m("Only {n} from this delivery can still come back.", { n: dl.qty - dl.returned }));
  const [inv] = await ctx.tx.select().from(invoices).where(eq(invoices.deliveryId, d.id));
  // Crediting the running total, less what was credited before, keeps partial returns exact to the paisa.
  const at = (qty: number) => price([{ qty, unitPrice: sl.unitPrice, vatRate: sl.vatRate }]);
  const before = at(dl.returned), after = at(dl.returned + input.qty);
  const net = after.net - before.net, vat = after.vat - before.vat;
  const { cleared, refund, refundBase } = await creditInvoice(ctx, inv!.id, net + vat);
  const no = await nextNo(ctx, "RET");
  const baseNet = toBase(net, inv!.rate), baseVat = toBase(vat, inv!.rate);

  let cost = 0;
  if (input.restock) {
    const share = (qty: number) => Math.round((dl.cogs * qty) / dl.qty);
    cost = share(dl.returned + input.qty) - share(dl.returned);
    let left = input.qty, given = 0;
    const back = [];
    for (const lot of await shippedLots(ctx, dl.id)) {
      const qty = Math.min(left, lot.qty);
      if (qty <= 0) break;
      left -= qty;
      const value = left === 0 ? cost - given : Math.round((cost * qty) / input.qty);
      given += value;
      back.push({ itemId: item.id, qty, value, lotId: lot.lotId });
    }
    await receive(ctx, back, d.warehouseId, no, m("Returned from {no}: {reason}", { no: d.no, reason: input.reason }));
  }
  await ctx.tx.update(deliveryLines).set({ returned: dl.returned + input.qty }).where(eq(deliveryLines.id, dl.id));
  await ctx.tx.update(salesOrders).set({ cogs: sql`${salesOrders.cogs} - ${cost}` }).where(eq(salesOrders.id, o.id));
  await ctx.tx.insert(goodsReturns).values({ no, deliveryLineId: dl.id, qty: input.qty, restocked: input.restock, reason: input.reason, credit: net + vat, baseNet, createdAt: ctx.at });
  await post(ctx, no, m("Return of {item}", { item: item.name }), [
    { account: ACC.salesReturns, debit: baseNet }, { account: ACC.vatOut, debit: baseVat },
    { account: ACC.receivable, credit: cleared }, { account: ACC.cash, credit: refundBase },
    { account: ACC.exchange, credit: baseNet + baseVat - cleared - refundBase },
    { account: ACC.stock, debit: cost }, { account: ACC.cogs, credit: cost },
  ]);
  await audit(ctx, o.no, m(refund ? "Took back {n} × {item} on {no}, credited {credit}, of which {refund} refunded" : "Took back {n} × {item} on {no}, credited {credit}", {
    n: input.qty, item: item.name, no, credit: { cash: net + vat, currency: o.currency }, refund: { cash: refund, currency: o.currency },
  }));
  return no;
}
