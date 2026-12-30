import { asc, eq, inArray } from "drizzle-orm";
import { items, stockMoves } from "@/db";
import { RuleError } from "@/lib/errors";
import { count } from "@/lib/format";
import type { Ctx } from "./context";

export type Quantity = { itemId: number; qty: number };

/** Row locks are always taken in id order so two operations can never deadlock each other. */
async function lock({ tx }: Ctx, ids: number[]) {
  const rows = await tx.select().from(items).where(inArray(items.id, ids)).orderBy(asc(items.id)).for("update");
  return new Map(rows.map((r) => [r.id, r]));
}

/** Merges repeated items so a document with the same part on two lines is checked as a whole. */
function merge(lines: Quantity[]) {
  const total = new Map<number, number>();
  for (const l of lines) total.set(l.itemId, (total.get(l.itemId) ?? 0) + l.qty);
  return total;
}

/**
 * Takes stock out at moving average cost and returns the total cost.
 * The last unit out carries all remaining value, so rounding never leaves value behind.
 */
export async function issue(ctx: Ctx, lines: Quantity[], docNo: string, note: string) {
  const wanted = merge(lines);
  const rows = await lock(ctx, [...wanted.keys()]);
  const short = [...wanted].flatMap(([id, qty]) => {
    const item = rows.get(id);
    if (!item) throw new RuleError("That item no longer exists.");
    return item.qtyOnHand < qty ? [`${item.name} (needs ${count(qty)} ${item.uom}, ${count(item.qtyOnHand)} in stock)`] : [];
  });
  if (short.length) throw new RuleError(`Not enough stock: ${short.join("; ")}.`);

  let cost = 0;
  for (const [id, qty] of wanted) {
    const item = rows.get(id)!;
    // BigInt keeps value × qty exact; the product can pass 2^53 for large stock.
    const value = qty === item.qtyOnHand ? item.stockValue
      : Number((BigInt(item.stockValue) * BigInt(qty) + BigInt(item.qtyOnHand) / 2n) / BigInt(item.qtyOnHand));
    await ctx.tx.update(items).set({ qtyOnHand: item.qtyOnHand - qty, stockValue: item.stockValue - value }).where(eq(items.id, id));
    await ctx.tx.insert(stockMoves).values({ itemId: id, qty: -qty, value: -value, docNo, note, userId: ctx.user.id, createdAt: ctx.at });
    cost += value;
  }
  return cost;
}

export async function receive(ctx: Ctx, lines: (Quantity & { value: number })[], docNo: string, note: string) {
  const rows = await lock(ctx, [...new Set(lines.map((l) => l.itemId))]);
  for (const line of lines) {
    const item = rows.get(line.itemId);
    if (!item) throw new RuleError("That item no longer exists.");
    item.qtyOnHand += line.qty;
    item.stockValue += line.value;
    await ctx.tx.update(items).set({ qtyOnHand: item.qtyOnHand, stockValue: item.stockValue }).where(eq(items.id, item.id));
    await ctx.tx.insert(stockMoves).values({ itemId: item.id, qty: line.qty, value: line.value, docNo, note, userId: ctx.user.id, createdAt: ctx.at });
  }
}
