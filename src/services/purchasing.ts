import { and, eq, inArray, ne } from "drizzle-orm";
import { invoices, items, parties, purchaseLines, purchaseOrders } from "@/db";
import { RuleError } from "@/lib/errors";
import { addDays, isoDate } from "@/lib/format";
import { ACC, audit, nextNo, post, require, type Ctx } from "./context";
import { checkLines, total, type OrderLine } from "./sales";
import { receive } from "./stock";

export async function createPurchase(ctx: Ctx, input: { supplierId: number; lines: OrderLine[] }) {
  require(ctx, "purchasing.write");
  checkLines(input.lines);
  const [supplier] = await ctx.tx.select().from(parties).where(and(eq(parties.id, input.supplierId), eq(parties.kind, "supplier")));
  if (!supplier) throw new RuleError("Choose a supplier.");
  const buyable = await ctx.tx.select({ id: items.id }).from(items)
    .where(and(inArray(items.id, input.lines.map((l) => l.itemId)), ne(items.kind, "finished")));
  if (buyable.length !== input.lines.length) throw new RuleError("Finished products are made here, not bought.");
  const no = await nextNo(ctx, "PO");
  const [po] = await ctx.tx.insert(purchaseOrders).values({
    no, supplierId: supplier.id, total: total(input.lines), createdBy: ctx.user.id, createdAt: ctx.at,
  }).returning();
  await ctx.tx.insert(purchaseLines).values(input.lines.map((l) => ({ ...l, orderId: po!.id })));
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

export async function receivePurchase(ctx: Ctx, id: number) {
  require(ctx, "purchasing.receive");
  const [po] = await ctx.tx.update(purchaseOrders).set({ status: "received", receivedAt: ctx.at })
    .where(and(eq(purchaseOrders.id, id), eq(purchaseOrders.status, "approved"))).returning();
  if (!po) throw new RuleError("Only an approved purchase order can be received.");
  const lines = await ctx.tx.select().from(purchaseLines).where(eq(purchaseLines.orderId, id));
  const [supplier] = await ctx.tx.select().from(parties).where(eq(parties.id, po.supplierId));
  await receive(ctx, lines.map((l) => ({ itemId: l.itemId, qty: l.qty, value: l.qty * l.unitPrice })), po.no, `Received from ${supplier!.name}`);
  const no = await nextNo(ctx, "BILL");
  await ctx.tx.insert(invoices).values({
    no, kind: "payable", partyId: supplier!.id, purchaseOrderId: id, total: po.total,
    dueDate: isoDate(addDays(ctx.at, supplier!.termsDays)), createdAt: ctx.at,
  });
  await post(ctx, po.no, `Materials from ${supplier!.name}`, [
    { account: ACC.stock, debit: po.total }, { account: ACC.payable, credit: po.total },
  ]);
  await audit(ctx, po.no, `Received the goods, billed as ${no}`);
}
