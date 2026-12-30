import { and, eq, inArray, ne, or, sql } from "drizzle-orm";
import {
  bomLines, currencies, employees, invoices, items, parties, purchaseLines, purchaseOrders, salesLines, salesOrders, stockMoves, users, workOrders,
} from "@/db";
import { DEMO_USERS } from "@/db/demo-accounts";
import { checkPassword, hashPassword } from "@/lib/crypto";
import { RuleError } from "@/lib/errors";
import { m } from "@/lib/i18n/message";
import type { Role } from "@/lib/permissions";
import { audit, require, type Ctx } from "./context";

/** Customers, suppliers, items, recipes, employees and users: the records every document points to. */

type Party = typeof parties.$inferInsert;
export type ContactInput = Pick<Party, "name" | "phone" | "city"> & { kind: "customer" | "supplier"; termsDays: number; leadDays: number; currency: string; chargesVat: boolean };
const writes = (kind: "customer" | "supplier") => (kind === "customer" ? "customers.write" : "suppliers.write");

/** Creates a contact, or changes one when an id is given. A contact never switches between customer and supplier. */
export async function saveContact(ctx: Ctx, id: number | null, input: ContactInput) {
  require(ctx, writes(input.kind));
  const [same] = await ctx.tx.select({ id: parties.id }).from(parties)
    .where(and(eq(parties.kind, input.kind), sql`lower(${parties.name}) = lower(${input.name})`, id ? ne(parties.id, id) : undefined));
  if (same) throw new RuleError(m("There is already a contact called {name}.", { name: input.name }));
  const [currency] = await ctx.tx.select().from(currencies).where(eq(currencies.code, input.currency));
  if (!currency) throw new RuleError("Choose a currency.");
  const [row] = id
    ? await ctx.tx.update(parties).set(input).where(and(eq(parties.id, id), eq(parties.kind, input.kind))).returning()
    : await ctx.tx.insert(parties).values(input).returning();
  if (!row) throw new RuleError("That contact no longer exists.");
  await audit(ctx, `CONTACT-${row.id}`, id ? m("Changed the details of {name}", { name: row.name }) : m("Added {name}", { name: row.name }));
  return row;
}

export async function setContactActive(ctx: Ctx, id: number, active: boolean) {
  const [row] = await ctx.tx.select().from(parties).where(eq(parties.id, id)).for("update");
  if (!row) throw new RuleError("That contact no longer exists.");
  require(ctx, writes(row.kind));
  if (!active) {
    const [open] = await ctx.tx.select({ id: invoices.id }).from(invoices).where(and(eq(invoices.partyId, id), sql`${invoices.paid} + ${invoices.credited} < ${invoices.total}`)).limit(1);
    const [sale] = await ctx.tx.select({ id: salesOrders.id }).from(salesOrders).where(and(eq(salesOrders.customerId, id), inArray(salesOrders.status, ["draft", "confirmed"]))).limit(1);
    const [buy] = await ctx.tx.select({ id: purchaseOrders.id }).from(purchaseOrders).where(and(eq(purchaseOrders.supplierId, id), inArray(purchaseOrders.status, ["draft", "approved"]))).limit(1);
    if (open || sale || buy) throw new RuleError("This contact still has open orders or unpaid invoices.");
    const [item] = await ctx.tx.select({ name: items.name }).from(items).where(and(eq(items.supplierId, id), eq(items.active, true))).limit(1);
    if (item) throw new RuleError(m("{item} is still bought from this supplier. Give it another supplier first.", { item: item.name }));
  }
  await ctx.tx.update(parties).set({ active }).where(eq(parties.id, id));
  await audit(ctx, `CONTACT-${id}`, active ? m("Restored {name}", { name: row.name }) : m("Archived {name}", { name: row.name }));
}

export type ItemInput = {
  sku: string; name: string; kind: "raw" | "component" | "finished"; uom: string; vatRate: number; reorderLevel: number;
  salePrice: number; buyPrice: number; labourCost: number; makeDays: number; supplierId: number | null;
};

export async function saveItem(ctx: Ctx, id: number | null, input: ItemInput) {
  require(ctx, "items.write");
  const [same] = await ctx.tx.select({ id: items.id }).from(items).where(and(sql`lower(${items.sku}) = lower(${input.sku})`, id ? ne(items.id, id) : undefined));
  if (same) throw new RuleError(m("The code {sku} is already in use.", { sku: input.sku }));

  // Keep only what applies to the kind of item, so a leftover price or supplier can never be used by mistake.
  const bought = input.kind === "raw";
  if (bought) {
    if (!input.supplierId) throw new RuleError("Choose a supplier.");
    const [supplier] = await ctx.tx.select().from(parties).where(and(eq(parties.id, input.supplierId), eq(parties.kind, "supplier"), eq(parties.active, true)));
    if (!supplier) throw new RuleError("Choose a supplier.");
    if (input.buyPrice <= 0) throw new RuleError("Enter the price you pay for it.");
  }
  if (input.kind === "finished" && input.salePrice <= 0) throw new RuleError("Enter the price you sell it for.");
  const values = {
    ...input, supplierId: bought ? input.supplierId : null, buyPrice: bought ? input.buyPrice : 0,
    salePrice: input.kind === "finished" ? input.salePrice : 0, labourCost: bought ? 0 : input.labourCost, makeDays: bought ? 1 : input.makeDays,
  };

  if (!id) {
    const [row] = await ctx.tx.insert(items).values(values).returning();
    await audit(ctx, `ITEM-${row!.id}`, m("Added {name}", { name: row!.name }));
    return row!;
  }
  const [old] = await ctx.tx.select().from(items).where(eq(items.id, id)).for("update");
  if (!old) throw new RuleError("That item no longer exists.");
  if (old.kind !== input.kind || old.uom !== input.uom) {
    // Changing "cm" to "pcs" would silently change the meaning of every past quantity.
    const [moved] = await ctx.tx.select({ id: stockMoves.id }).from(stockMoves).where(eq(stockMoves.itemId, id)).limit(1);
    const [used] = await ctx.tx.select({ id: bomLines.productId }).from(bomLines).where(or(eq(bomLines.productId, id), eq(bomLines.componentId, id))).limit(1);
    if (moved || used || await hasOpenDocuments(ctx, id)) throw new RuleError("The type and unit cannot change once an item has been used. Add a new item instead.");
  }
  const [row] = await ctx.tx.update(items).set(values).where(eq(items.id, id)).returning();
  await audit(ctx, `ITEM-${id}`, m("Changed the details of {name}", { name: row!.name }));
  return row!;
}

async function hasOpenDocuments({ tx }: Ctx, itemId: number) {
  const [sale] = await tx.select({ id: salesLines.id }).from(salesLines).innerJoin(salesOrders, eq(salesOrders.id, salesLines.orderId))
    .where(and(eq(salesLines.itemId, itemId), inArray(salesOrders.status, ["draft", "confirmed"]))).limit(1);
  const [buy] = await tx.select({ id: purchaseLines.id }).from(purchaseLines).innerJoin(purchaseOrders, eq(purchaseOrders.id, purchaseLines.orderId))
    .where(and(eq(purchaseLines.itemId, itemId), inArray(purchaseOrders.status, ["draft", "approved"]))).limit(1);
  const [job] = await tx.select({ id: workOrders.id }).from(workOrders).where(and(eq(workOrders.productId, itemId), inArray(workOrders.status, ["planned", "released"]))).limit(1);
  return Boolean(sale || buy || job);
}

export async function setItemActive(ctx: Ctx, id: number, active: boolean) {
  require(ctx, "items.write");
  const [row] = await ctx.tx.select().from(items).where(eq(items.id, id)).for("update");
  if (!row) throw new RuleError("That item no longer exists.");
  if (!active) {
    if (row.qtyOnHand > 0) throw new RuleError("This item is still in stock, so it cannot be archived.");
    if (await hasOpenDocuments(ctx, id)) throw new RuleError("This item is still on an open order.");
    const [parent] = await ctx.tx.select({ name: items.name }).from(bomLines).innerJoin(items, eq(items.id, bomLines.productId))
      .where(and(eq(bomLines.componentId, id), eq(items.active, true))).limit(1);
    if (parent) throw new RuleError(m("{item} still uses this in its recipe.", { item: parent.name }));
  } else if (row.supplierId) {
    const [supplier] = await ctx.tx.select().from(parties).where(eq(parties.id, row.supplierId));
    if (!supplier!.active) throw new RuleError(m("Its supplier {name} is archived. Restore the supplier first.", { name: supplier!.name }));
  }
  await ctx.tx.update(items).set({ active }).where(eq(items.id, id));
  await audit(ctx, `ITEM-${id}`, active ? m("Restored {name}", { name: row.name }) : m("Archived {name}", { name: row.name }));
}

/** Replaces the recipe (bill of materials) of an item made here. Jobs already started keep the materials they took. */
export async function saveRecipe(ctx: Ctx, productId: number, lines: { componentId: number; qty: number }[]) {
  require(ctx, "recipes.write");
  // Two edits at once could each be fine alone and form a loop together.
  await ctx.tx.execute(sql`select pg_advisory_xact_lock(41003)`);
  const [product] = await ctx.tx.select().from(items).where(eq(items.id, productId));
  if (!product || product.kind === "raw") throw new RuleError("Only items made here have a recipe.");
  if (!lines.length) throw new RuleError("Add at least one item.");
  if (new Set(lines.map((l) => l.componentId)).size !== lines.length) throw new RuleError("Each item can appear only once. Change its quantity instead.");
  const parts = await ctx.tx.select().from(items).where(inArray(items.id, lines.map((l) => l.componentId)));
  if (parts.length !== lines.length || parts.some((p) => !p.active || p.kind === "finished")) throw new RuleError("A recipe can use bought materials and parts made here.");

  const uses = Map.groupBy(await ctx.tx.select().from(bomLines).where(ne(bomLines.productId, productId)), (l) => l.productId);
  const seen = new Set<number>();
  const queue = lines.map((l) => l.componentId);
  for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
    if (id === productId) throw new RuleError(m("{item} would end up containing itself.", { item: product.name }));
    if (seen.has(id)) continue;
    seen.add(id);
    queue.push(...(uses.get(id) ?? []).map((l) => l.componentId));
  }
  await ctx.tx.delete(bomLines).where(eq(bomLines.productId, productId));
  await ctx.tx.insert(bomLines).values(lines.map((l) => ({ ...l, productId })));
  await audit(ctx, `ITEM-${productId}`, m("Changed the recipe of {item}", { item: product.name }));
}

export type EmployeeInput = { name: string; title: string; department: string; salary: number; joinedOn: string; leftOn: string | null };

export async function saveEmployee(ctx: Ctx, id: number | null, input: EmployeeInput) {
  require(ctx, "people.write");
  if (input.salary <= 0) throw new RuleError("Enter an amount greater than zero.");
  if (input.leftOn && input.leftOn < input.joinedOn) throw new RuleError("The last day cannot be before the first day.");
  const [row] = id
    ? await ctx.tx.update(employees).set(input).where(eq(employees.id, id)).returning()
    : await ctx.tx.insert(employees).values(input).returning();
  if (!row) throw new RuleError("That employee no longer exists.");
  await audit(ctx, `EMPLOYEE-${row.id}`, id ? m("Changed the details of {name}", { name: row.name }) : m("Added {name}", { name: row.name }));
  return row;
}

/** In demo mode the shared accounts are open to everyone, so nobody may lock the others out of them. */
function protectDemo(email: string) {
  if (process.env.DEMO_MODE === "true" && DEMO_USERS.some((u) => u.email === email)) throw new RuleError("The demo accounts are shared, so they cannot be changed.");
}
function checkNewPassword(password: string) {
  if (password.length < 10) throw new RuleError("Use at least 10 characters for the password.");
}

export async function addUser(ctx: Ctx, input: { name: string; email: string; role: Role; password: string }) {
  require(ctx, "team.write");
  checkNewPassword(input.password);
  const email = input.email.toLowerCase();
  const [taken] = await ctx.tx.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (taken) throw new RuleError("Someone already signs in with that email.");
  const [row] = await ctx.tx.insert(users).values({ name: input.name, email, role: input.role, passwordHash: hashPassword(input.password) }).returning();
  await audit(ctx, `USER-${row!.id}`, m("Added {name}", { name: row!.name }));
  return row!;
}

/** Nobody can change their own role or access, so there is always at least one administrator left. */
async function otherUser(ctx: Ctx, id: number) {
  require(ctx, "team.write");
  if (id === ctx.user.id) throw new RuleError("You cannot change your own role or access.");
  const [row] = await ctx.tx.select().from(users).where(eq(users.id, id)).for("update");
  if (!row) throw new RuleError("That user no longer exists.");
  protectDemo(row.email);
  return row;
}

/** Changes a role, and sets a new password when one is given. */
export async function changeUser(ctx: Ctx, id: number, input: { role: Role; password: string }) {
  const row = await otherUser(ctx, id);
  if (input.role !== row.role) {
    await ctx.tx.update(users).set({ role: input.role }).where(eq(users.id, id));
    await audit(ctx, `USER-${id}`, m("Changed the role of {name}", { name: row.name }));
  }
  if (input.password) {
    checkNewPassword(input.password);
    await ctx.tx.update(users).set({ passwordHash: hashPassword(input.password), passwordChangedAt: ctx.at, failedLogins: 0, lockedUntil: null }).where(eq(users.id, id));
    await audit(ctx, `USER-${id}`, m("Set a new password for {name}", { name: row.name }));
  }
}

export async function setUserActive(ctx: Ctx, id: number, active: boolean) {
  const row = await otherUser(ctx, id);
  await ctx.tx.update(users).set({ active }).where(eq(users.id, id));
  await audit(ctx, `USER-${id}`, active ? m("Gave {name} access again", { name: row.name }) : m("Removed access for {name}", { name: row.name }));
}

export async function changeOwnPassword(ctx: Ctx, current: string, next: string) {
  const [row] = await ctx.tx.select().from(users).where(eq(users.id, ctx.user.id)).for("update");
  protectDemo(row!.email);
  if (!checkPassword(current, row!.passwordHash)) throw new RuleError("Your current password is not right.");
  checkNewPassword(next);
  await ctx.tx.update(users).set({ passwordHash: hashPassword(next), passwordChangedAt: ctx.at }).where(eq(users.id, row!.id));
  await audit(ctx, `USER-${row!.id}`, "Changed their own password");
}
