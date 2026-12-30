import { m } from "@/lib/i18n/message";
import { and, eq } from "drizzle-orm";
import { bomLines, items, workOrders } from "@/db";
import { RuleError } from "@/lib/errors";
import { isoDate, shiftDate } from "@/lib/format";
import { ACC, audit, nextNo, post, require, type Ctx } from "./context";
import { factory, issue, receive, sum, warehouse } from "./stock";

export async function createWork(ctx: Ctx, input: { productId: number; qty: number }) {
  require(ctx, "production.write");
  const bom = await ctx.tx.select().from(bomLines).where(eq(bomLines.productId, input.productId));
  if (!bom.length) throw new RuleError("Choose an item that has a bill of materials.");
  const [product] = await ctx.tx.select().from(items).where(eq(items.id, input.productId));
  if (!product!.active) throw new RuleError("This item is archived. Restore it first.");
  const site = await factory(ctx);
  const no = await nextNo(ctx, "WO");
  const [wo] = await ctx.tx.insert(workOrders).values({ no, ...input, warehouseId: site.id, dueOn: shiftDate(isoDate(ctx.at), product!.makeDays), createdBy: ctx.user.id, createdAt: ctx.at }).returning();
  await audit(ctx, no, "Created the work order");
  return wo!;
}

/** Issues every material on the bill at once. If one part is short, nothing moves. */
export async function releaseWork(ctx: Ctx, id: number) {
  require(ctx, "production.write");
  const [wo] = await ctx.tx.update(workOrders).set({ status: "released", releasedAt: ctx.at })
    .where(and(eq(workOrders.id, id), eq(workOrders.status, "planned"))).returning();
  if (!wo) throw new RuleError("Only a planned work order can be started.");
  const bom = await ctx.tx.select().from(bomLines).where(eq(bomLines.productId, wo.productId));
  const site = await warehouse(ctx, wo.warehouseId);
  const materialCost = sum(await issue(ctx, bom.map((l) => ({ itemId: l.componentId, qty: l.qty * wo.qty })), site, wo.no, "Issued to the shop floor"));
  await ctx.tx.update(workOrders).set({ materialCost }).where(eq(workOrders.id, id));
  await post(ctx, wo.no, "Materials issued to production", [
    { account: ACC.wip, debit: materialCost }, { account: ACC.stock, credit: materialCost },
  ]);
  await audit(ctx, wo.no, "Started work and issued materials");
}

export async function completeWork(ctx: Ctx, id: number) {
  require(ctx, "production.write");
  const [wo] = await ctx.tx.update(workOrders).set({ status: "completed", completedAt: ctx.at })
    .where(and(eq(workOrders.id, id), eq(workOrders.status, "released"))).returning();
  if (!wo) throw new RuleError("Only a work order that has started can be finished.");
  const [product] = await ctx.tx.select().from(items).where(eq(items.id, wo.productId));
  const labourCost = product!.labourCost * wo.qty;
  const value = wo.materialCost + labourCost;
  await ctx.tx.update(workOrders).set({ labourCost }).where(eq(workOrders.id, id));
  await receive(ctx, [{ itemId: wo.productId, qty: wo.qty, value }], wo.warehouseId, wo.no, "Finished on the shop floor");
  await post(ctx, wo.no, m("Finished {n} × {item}", { n: wo.qty, item: product!.name }), [
    { account: ACC.stock, debit: value }, { account: ACC.wip, credit: wo.materialCost },
    { account: ACC.labourAbsorbed, credit: labourCost },
  ]);
  await audit(ctx, wo.no, "Finished the work order");
}

export async function cancelWork(ctx: Ctx, id: number) {
  require(ctx, "production.write");
  const [wo] = await ctx.tx.update(workOrders).set({ status: "cancelled" })
    .where(and(eq(workOrders.id, id), eq(workOrders.status, "planned"))).returning();
  if (!wo) throw new RuleError("Only a planned work order can be cancelled.");
  await audit(ctx, wo.no, "Cancelled the work order");
}
