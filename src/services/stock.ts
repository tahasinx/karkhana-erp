import { asMessage, m, type Message, type Text } from "@/lib/i18n/message";
import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import { deliveries, deliveryLines, items, lots, salesLines, stockLevels, stockMoves, warehouses } from "@/db";
import { RuleError } from "@/lib/errors";
import { isoDate } from "@/lib/format";
import { audit, nextNo, require, type Ctx } from "./context";

export type Quantity = { itemId: number; qty: number };
export type Arrival = Quantity & { value: number; lotId?: number; supplierBatch?: string; expiresOn?: string };

export async function factory({ tx }: Ctx) {
  const [row] = await tx.select().from(warehouses).where(eq(warehouses.isFactory, true));
  if (!row) throw new RuleError("Set up a factory warehouse first.");
  return row;
}
export async function warehouse({ tx }: Ctx, id: number) {
  const [row] = await tx.select().from(warehouses).where(eq(warehouses.id, id));
  if (!row) throw new RuleError("Choose a warehouse.");
  return row;
}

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
/** value × part ÷ whole, rounded half up without losing precision. */
const share = (value: number, part: number, whole: number) =>
  part === whole ? value : Number((BigInt(value) * BigInt(part) * 2n + BigInt(whole)) / (BigInt(whole) * 2n));

/** Batches to take from: the one that expires first, then the oldest. Expired goods are never used. */
async function pick(ctx: Ctx, itemId: number, warehouseId: number, qty: number, lotId?: number) {
  const rows = await ctx.tx.select({ lotId: lots.id, qty: stockLevels.qty, expiresOn: lots.expiresOn }).from(stockLevels)
    .innerJoin(lots, eq(lots.id, stockLevels.lotId))
    .where(and(eq(lots.itemId, itemId), eq(stockLevels.warehouseId, warehouseId), gt(stockLevels.qty, 0), lotId ? eq(lots.id, lotId) : undefined))
    .orderBy(sql`${lots.expiresOn} asc nulls last`, asc(lots.id));
  const today = isoDate(ctx.at);
  const usable = lotId ? rows : rows.filter((r) => !r.expiresOn || r.expiresOn >= today);
  const total = usable.reduce((s, r) => s + r.qty, 0);
  const taken: { lotId: number; qty: number }[] = [];
  for (let left = qty, i = 0; left > 0 && i < usable.length; i++) {
    const take = Math.min(left, usable[i]!.qty);
    taken.push({ lotId: usable[i]!.lotId, qty: take });
    left -= take;
  }
  return { total, taken };
}

const shift = (ctx: Ctx, lotId: number, warehouseId: number, qty: number) =>
  qty < 0
    ? ctx.tx.update(stockLevels).set({ qty: sql`${stockLevels.qty} + ${qty}` }).where(and(eq(stockLevels.lotId, lotId), eq(stockLevels.warehouseId, warehouseId)))
    : ctx.tx.insert(stockLevels).values({ lotId, warehouseId, qty })
      .onConflictDoUpdate({ target: [stockLevels.lotId, stockLevels.warehouseId], set: { qty: sql`${stockLevels.qty} + ${qty}` } });

/**
 * Takes stock out of one warehouse at the company's moving average cost and returns the cost per item.
 * The last unit out carries all remaining value, so rounding never leaves value behind.
 */
export async function issue(ctx: Ctx, lines: Quantity[], from: { id: number; name: string }, docNo: string, note: Text, lotId?: number) {
  const wanted = merge(lines);
  const rows = await lock(ctx, [...wanted.keys()]);
  const picks = new Map<number, Awaited<ReturnType<typeof pick>>>();
  const short: Message[] = [];
  for (const [id, qty] of wanted) {
    const item = rows.get(id);
    if (!item) throw new RuleError("That item no longer exists.");
    const found = await pick(ctx, id, from.id, qty, lotId);
    picks.set(id, found);
    if (found.total < qty) short.push(m("{item} (needs {n}, {usable} usable)", { item: item.name, n: qty, usable: found.total }));
  }
  if (short.length) throw new RuleError(m("Not enough stock in {warehouse}: {items}.", { warehouse: from.name, items: { list: short } }));

  const costs = new Map<number, number>();
  for (const [id, qty] of wanted) {
    const item = rows.get(id)!;
    const value = share(item.stockValue, qty, item.qtyOnHand);
    await ctx.tx.update(items).set({ qtyOnHand: item.qtyOnHand - qty, stockValue: item.stockValue - value }).where(eq(items.id, id));
    let doneQty = 0, doneValue = 0;
    for (const lot of picks.get(id)!.taken) {
      doneQty += lot.qty;
      const upTo = share(value, doneQty, qty);
      await shift(ctx, lot.lotId, from.id, -lot.qty);
      await ctx.tx.insert(stockMoves).values({ itemId: id, qty: -lot.qty, value: doneValue - upTo, lotId: lot.lotId, warehouseId: from.id, docNo, note: asMessage(note).key, noteParams: asMessage(note).params, userId: ctx.user.id, createdAt: ctx.at });
      doneValue = upTo;
    }
    costs.set(id, value);
  }
  return costs;
}
export const sum = (costs: Map<number, number>) => [...costs.values()].reduce((a, b) => a + b, 0);

/** Puts stock into a warehouse. Each line becomes a new batch unless it names an existing one. */
export async function receive(ctx: Ctx, lines: Arrival[], warehouseId: number, docNo: string, note: Text) {
  const rows = await lock(ctx, [...new Set(lines.map((l) => l.itemId))]);
  const used: number[] = [];
  for (const line of lines) {
    const item = rows.get(line.itemId);
    if (!item) throw new RuleError("That item no longer exists.");
    let lotId = line.lotId;
    if (!lotId) {
      const [lot] = await ctx.tx.insert(lots).values({
        no: await nextNo(ctx, "LOT"), itemId: item.id, docNo, supplierBatch: line.supplierBatch || null, expiresOn: line.expiresOn || null, createdAt: ctx.at,
      }).returning();
      lotId = lot!.id;
    }
    item.qtyOnHand += line.qty;
    item.stockValue += line.value;
    await ctx.tx.update(items).set({ qtyOnHand: item.qtyOnHand, stockValue: item.stockValue }).where(eq(items.id, item.id));
    await shift(ctx, lotId, warehouseId, line.qty);
    await ctx.tx.insert(stockMoves).values({ itemId: item.id, qty: line.qty, value: line.value, lotId, warehouseId, docNo, note: asMessage(note).key, noteParams: asMessage(note).params, userId: ctx.user.id, createdAt: ctx.at });
    used.push(lotId);
  }
  return used;
}

/** Moves stock between warehouses. Batches keep their identity and the company's stock value does not change. */
export async function transfer(ctx: Ctx, input: { itemId: number; qty: number; fromId: number; toId: number }) {
  require(ctx, "stock.move");
  if (input.fromId === input.toId) throw new RuleError("Choose two different warehouses.");
  const from = await warehouse(ctx, input.fromId), to = await warehouse(ctx, input.toId);
  const item = (await lock(ctx, [input.itemId])).get(input.itemId);
  if (!item) throw new RuleError("Choose an item.");
  const { total, taken } = await pick(ctx, item.id, from.id, input.qty);
  if (total < input.qty) throw new RuleError(m("Only {n} of {item} can be moved out of {warehouse}.", { n: total, item: item.name, warehouse: from.name }));
  const no = await nextNo(ctx, "TR");
  for (const lot of taken) {
    const value = share(item.stockValue, lot.qty, item.qtyOnHand);
    const common = { itemId: item.id, lotId: lot.lotId, docNo: no, userId: ctx.user.id, createdAt: ctx.at };
    await shift(ctx, lot.lotId, from.id, -lot.qty);
    await shift(ctx, lot.lotId, to.id, lot.qty);
    await ctx.tx.insert(stockMoves).values([
      { ...common, qty: -lot.qty, value: -value, warehouseId: from.id, note: "Moved to {warehouse}", noteParams: { warehouse: to.name } },
      { ...common, qty: lot.qty, value, warehouseId: to.id, note: "Moved from {warehouse}", noteParams: { warehouse: from.name } },
    ]);
  }
  await audit(ctx, no, m("Moved {n} × {item} from {from} to {to}", { n: input.qty, item: item.name, from: from.name, to: to.name }));
  return no;
}

/** The batches a delivery took for one line that have not come back yet, newest pick first. */
export async function shippedLots(ctx: Ctx, deliveryLineId: number) {
  const { rows } = await ctx.tx.execute<{ lotId: number; qty: number }>(sql`
    select m.lot_id as "lotId", -sum(m.qty) as qty from ${stockMoves} m
    join ${deliveryLines} dl on dl.id = ${deliveryLineId} join ${deliveries} d on d.id = dl.delivery_id join ${salesLines} sl on sl.id = dl.sales_line_id
    where m.item_id = sl.item_id and (m.doc_no = d.no or m.doc_no in (select no from goods_returns where delivery_line_id = dl.id))
    group by m.lot_id having sum(m.qty) < 0 order by max(m.id) desc`);
  return rows;
}

export async function createWarehouse(ctx: Ctx, input: { name: string; city: string }) {
  require(ctx, "stock.setup");
  const [taken] = await ctx.tx.select().from(warehouses).where(eq(warehouses.name, input.name));
  if (taken) throw new RuleError("A warehouse with that name already exists.");
  await ctx.tx.insert(warehouses).values(input);
  await audit(ctx, "WAREHOUSE", m("Added the warehouse {name}", { name: input.name }));
}
