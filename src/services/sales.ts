import { and, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import {
  bomLines, invoices, items, parties, purchaseLines, purchaseOrders, salesLines, salesOrders, workOrders,
} from "@/db";
import { RuleError } from "@/lib/errors";
import { addDays, isoDate } from "@/lib/format";
import { planRequirements } from "@/lib/planning";
import { ACC, audit, nextNo, post, require, type Ctx } from "./context";
import { issue } from "./stock";

export type OrderLine = { itemId: number; qty: number; unitPrice: number };
export const total = (lines: OrderLine[]) => lines.reduce((sum, l) => sum + l.qty * l.unitPrice, 0);

export function checkLines(lines: OrderLine[]) {
  if (lines.length === 0) throw new RuleError("Add at least one item.");
  if (new Set(lines.map((l) => l.itemId)).size !== lines.length) throw new RuleError("Each item can appear only once. Change its quantity instead.");
}

export async function createSale(ctx: Ctx, input: { customerId: number; dueDate: string; lines: OrderLine[] }) {
  require(ctx, "sales.write");
  checkLines(input.lines);
  const [customer] = await ctx.tx.select().from(parties).where(and(eq(parties.id, input.customerId), eq(parties.kind, "customer")));
  if (!customer) throw new RuleError("Choose a customer.");
  const sellable = await ctx.tx.select({ id: items.id }).from(items)
    .where(and(inArray(items.id, input.lines.map((l) => l.itemId)), eq(items.kind, "finished")));
  if (sellable.length !== input.lines.length) throw new RuleError("Only finished products can be sold.");
  const no = await nextNo(ctx, "SO");
  const [order] = await ctx.tx.insert(salesOrders).values({
    no, customerId: customer.id, dueDate: input.dueDate, total: total(input.lines), createdBy: ctx.user.id, createdAt: ctx.at,
  }).returning();
  await ctx.tx.insert(salesLines).values(input.lines.map((l) => ({ ...l, orderId: order!.id })));
  await audit(ctx, no, "Created the sales order");
  return order!;
}

/** Moves an order from one status to another. A repeated click finds no matching row and is refused. */
async function advance(ctx: Ctx, id: number, from: "draft" | "confirmed", set: Partial<typeof salesOrders.$inferInsert>) {
  const [order] = await ctx.tx.update(salesOrders).set(set)
    .where(and(eq(salesOrders.id, id), eq(salesOrders.status, from))).returning();
  if (!order) throw new RuleError(`This order is no longer ${from}. Reload to see its current state.`);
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
 * What is free to use: stock plus everything already on its way, less what other confirmed
 * orders and planned jobs have a claim on.
 */
async function availability(ctx: Ctx, exceptOrder: number) {
  const { tx } = ctx;
  const all = await tx.select().from(items);
  const free = new Map(all.map((i) => [i.id, i.qtyOnHand]));
  const add = (rows: { id: number; qty: number }[], sign: 1 | -1) =>
    rows.forEach((r) => free.set(r.id, (free.get(r.id) ?? 0) + sign * r.qty));
  add(await tx.select({ id: purchaseLines.itemId, qty: sql<number>`sum(${purchaseLines.qty})` }).from(purchaseLines)
    .innerJoin(purchaseOrders, eq(purchaseOrders.id, purchaseLines.orderId))
    .where(inArray(purchaseOrders.status, ["draft", "approved"])).groupBy(purchaseLines.itemId), 1);
  add(await tx.select({ id: workOrders.productId, qty: sql<number>`sum(${workOrders.qty})` }).from(workOrders)
    .where(inArray(workOrders.status, ["planned", "released"])).groupBy(workOrders.productId), 1);
  add(await tx.select({ id: salesLines.itemId, qty: sql<number>`sum(${salesLines.qty})` }).from(salesLines)
    .innerJoin(salesOrders, eq(salesOrders.id, salesLines.orderId))
    .where(and(eq(salesOrders.status, "confirmed"), ne(salesOrders.id, exceptOrder))).groupBy(salesLines.itemId), -1);
  add(await tx.select({ id: bomLines.componentId, qty: sql<number>`sum(${bomLines.qty} * ${workOrders.qty})` }).from(workOrders)
    .innerJoin(bomLines, eq(bomLines.productId, workOrders.productId))
    .where(eq(workOrders.status, "planned")).groupBy(bomLines.componentId), -1);
  return { all, free };
}

/** Creates the work orders and purchase orders needed to fulfil a confirmed order. */
export async function planSale(ctx: Ctx, id: number) {
  require(ctx, "production.write");
  // Two planners working at once would both claim the same free stock.
  await ctx.tx.execute(sql`select pg_advisory_xact_lock(41001)`);
  const [order] = await ctx.tx.update(salesOrders).set({ plannedAt: ctx.at })
    .where(and(eq(salesOrders.id, id), eq(salesOrders.status, "confirmed"), isNull(salesOrders.plannedAt))).returning();
  if (!order) throw new RuleError("Only a confirmed order that has not been planned yet can be planned.");

  const lines = await ctx.tx.select().from(salesLines).where(eq(salesLines.orderId, id));
  const bom = await ctx.tx.select().from(bomLines);
  const { all, free } = await availability(ctx, id);
  const made = new Set(bom.map((l) => l.productId));
  const { make, buy } = planRequirements(
    lines, all.map((i) => ({ id: i.id, name: i.name, made: made.has(i.id), available: free.get(i.id) ?? 0 })), bom,
  );
  const byId = new Map(all.map((i) => [i.id, i]));

  for (const need of make) {
    const no = await nextNo(ctx, "WO");
    await ctx.tx.insert(workOrders).values({ no, productId: need.itemId, qty: need.qty, salesOrderId: id, createdBy: ctx.user.id, createdAt: ctx.at });
    await audit(ctx, no, `Planned for ${order.no}`);
  }
  for (const [supplierId, needs] of Map.groupBy(buy, (n) => byId.get(n.itemId)!.supplierId)) {
    if (!supplierId) throw new RuleError(`${byId.get(needs[0]!.itemId)!.name} has no supplier. Set one, then plan again.`);
    const poLines = needs.map((n) => ({ itemId: n.itemId, qty: n.qty, unitPrice: byId.get(n.itemId)!.buyPrice }));
    const no = await nextNo(ctx, "PO");
    const [po] = await ctx.tx.insert(purchaseOrders).values({
      no, supplierId, salesOrderId: id, total: total(poLines), createdBy: ctx.user.id, createdAt: ctx.at,
    }).returning();
    await ctx.tx.insert(purchaseLines).values(poLines.map((l) => ({ ...l, orderId: po!.id })));
    await audit(ctx, no, `Planned for ${order.no}`);
  }
  await audit(ctx, order.no, make.length + buy.length ? "Planned production and purchasing" : "Planned: everything is in stock");
}

/** Goods leave, revenue and cost are recognised, and the invoice is raised, all or nothing. */
export async function deliverSale(ctx: Ctx, id: number) {
  require(ctx, "sales.deliver");
  const order = await advance(ctx, id, "confirmed", { status: "delivered", deliveredAt: ctx.at });
  const lines = await ctx.tx.select().from(salesLines).where(eq(salesLines.orderId, id));
  const [customer] = await ctx.tx.select().from(parties).where(eq(parties.id, order.customerId));
  const cogs = await issue(ctx, lines, order.no, `Delivered to ${customer!.name}`);
  await ctx.tx.update(salesOrders).set({ cogs }).where(eq(salesOrders.id, id));
  const no = await nextNo(ctx, "INV");
  await ctx.tx.insert(invoices).values({
    no, kind: "receivable", partyId: customer!.id, salesOrderId: id, total: order.total,
    dueDate: isoDate(addDays(ctx.at, customer!.termsDays)), createdAt: ctx.at,
  });
  await post(ctx, order.no, `Sale to ${customer!.name}`, [
    { account: ACC.receivable, debit: order.total }, { account: ACC.sales, credit: order.total },
    { account: ACC.cogs, debit: cogs }, { account: ACC.stock, credit: cogs },
  ]);
  await audit(ctx, order.no, `Delivered and invoiced as ${no}`);
}
