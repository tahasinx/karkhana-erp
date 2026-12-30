import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getDb, getPool, invoices, items, journalEntries, journalLines, purchaseOrders, salesOrders, users, workOrders } from "@/db";
import { DEMO_PASSWORD, seedDemo, wipe } from "@/db/demo";
import { seal, unseal } from "@/lib/crypto";
import type { Role, User } from "@/lib/permissions";
import { signIn } from "@/services/auth";
import { transact } from "@/services/context";
import { payInvoice, reconcile } from "@/services/money";
import { runPayroll } from "@/services/people";
import { completeWork, releaseWork } from "@/services/production";
import { approvePurchase, createPurchase, receivePurchase } from "@/services/purchasing";
import { confirmSale, createSale, deliverSale, planSale } from "@/services/sales";
import { issue, receive } from "@/services/stock";

if (!process.env.DATABASE_URL?.includes("test")) throw new Error("Tests erase data. Point DATABASE_URL at a database with 'test' in its name.");
const db = getDb();
let who: Record<Role, User>;
const bySku = async (sku: string) => (await db.select().from(items).where(eq(items.sku, sku)))[0]!;
const booksAgree = async () => expect((await reconcile()).filter((c) => !c.ok)).toEqual([]);

beforeEach(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  await wipe();
  await seedDemo();
  who = Object.fromEntries((await db.select().from(users)).map((u) => [u.role, u])) as unknown as Record<Role, User>;
});
afterAll(() => getPool().end());

describe("order to cash", () => {
  it("takes an order through planning, buying, making, delivery and payment with the books agreeing", async () => {
    await booksAgree();
    const bike = await bySku("SHAPLA-26");
    const so = await transact(who.sales, (c) => createSale(c, { customerId: 1, dueDate: "2027-03-01", lines: [{ itemId: bike.id, qty: 30, unitPrice: bike.salePrice }] }));
    await transact(who.sales, (c) => confirmSale(c, so.id));
    await expect(transact(who.sales, (c) => deliverSale(c, so.id))).rejects.toThrow(/Not enough stock/);
    await transact(who.production, (c) => planSale(c, so.id));
    await expect(transact(who.production, (c) => planSale(c, so.id))).rejects.toThrow(/not been planned/);

    for (const po of await db.select().from(purchaseOrders).orderBy(purchaseOrders.id)) {
      if (po.status === "draft") await transact(who.accounts, (c) => approvePurchase(c, po.id));
      if (po.status !== "received") await transact(who.purchasing, (c) => receivePurchase(c, po.id));
    }
    for (const wo of await db.select().from(workOrders).orderBy(workOrders.id)) {
      if (wo.status === "planned") await transact(who.production, (c) => releaseWork(c, wo.id));
      if (wo.status !== "completed") await transact(who.production, (c) => completeWork(c, wo.id));
    }
    await booksAgree();
    await transact(who.sales, (c) => deliverSale(c, so.id));
    const [inv] = await db.select().from(invoices).where(eq(invoices.salesOrderId, so.id));
    expect(inv!.total).toBe(30 * bike.salePrice);
    await transact(who.accounts, (c) => payInvoice(c, inv!.id, inv!.total));
    await expect(transact(who.accounts, (c) => payInvoice(c, inv!.id, 1))).rejects.toThrow(/still open/);
    const [done] = await db.select().from(salesOrders).where(eq(salesOrders.id, so.id));
    expect(done!.cogs).toBeGreaterThan(0);
    expect(done!.cogs).toBeLessThan(done!.total);
    await booksAgree();
  });
});

describe("concurrency", () => {
  it("delivers once when two people click at the same moment", async () => {
    const bike = await bySku("SHAPLA-26");
    const so = await transact(who.sales, (c) => createSale(c, { customerId: 1, dueDate: "2027-03-01", lines: [{ itemId: bike.id, qty: 1, unitPrice: 100 }] }));
    await transact(who.sales, (c) => confirmSale(c, so.id));
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => transact(who.sales, (c) => deliverSale(c, so.id))));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    await booksAgree();
  });
  it("never oversells stock under parallel issues", async () => {
    const seat = await bySku("SEAT");
    const each = Math.ceil(seat.qtyOnHand / 5);
    const results = await Promise.allSettled(Array.from({ length: 12 }, () =>
      transact(who.admin, (c) => issue(c, [{ itemId: seat.id, qty: each }], "T", "test"))));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(Math.floor(seat.qtyOnHand / each));
    expect((await bySku("SEAT")).qtyOnHand).toBe(seat.qtyOnHand % each);
  });
  it("gives every document its own number", async () => {
    const seat = await bySku("SEAT");
    const pos = await Promise.all(Array.from({ length: 10 }, () => transact(who.purchasing, (c) =>
      createPurchase(c, { supplierId: 7, lines: [{ itemId: seat.id, qty: 1, unitPrice: 100 }] }))));
    expect(new Set(pos.map((p) => p.no)).size).toBe(10);
  });
});

describe("costing", () => {
  it("leaves no value behind when the last unit goes out", async () => {
    const [part] = await db.insert(items).values({ sku: "T1", name: "Test part", kind: "raw", uom: "pcs" }).returning();
    await transact(who.admin, (c) => receive(c, [{ itemId: part!.id, qty: 3, value: 100 }], "T", "in"));
    const costs = [];
    for (let i = 0; i < 3; i++) costs.push(await transact(who.admin, (c) => issue(c, [{ itemId: part!.id, qty: 1 }], "T", "out")));
    expect(costs.reduce((a, b) => a + b)).toBe(100);
    expect(await bySku("T1")).toMatchObject({ qtyOnHand: 0, stockValue: 0 });
  });
});

describe("controls", () => {
  it("checks the role inside the service, not only in the interface", async () => {
    await expect(transact(who.sales, (c) => payInvoice(c, 1, 100))).rejects.toThrow(/role does not allow/);
    await expect(transact(who.purchasing, (c) => runPayroll(c, "2026-01"))).rejects.toThrow(/role does not allow/);
  });
  it("stops anyone, even an administrator, approving their own purchase order", async () => {
    const seat = await bySku("SEAT");
    const po = await transact(who.admin, (c) => createPurchase(c, { supplierId: 7, lines: [{ itemId: seat.id, qty: 5, unitPrice: 100 }] }));
    await expect(transact(who.admin, (c) => approvePurchase(c, po.id))).rejects.toThrow(/Someone else/);
    expect((await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, po.id)))[0]!.status).toBe("draft");
    await transact(who.accounts, (c) => approvePurchase(c, po.id));
  });
  it("refuses an unbalanced journal entry at the database itself", async () => {
    await expect(db.transaction(async (tx) => {
      const [e] = await tx.insert(journalEntries).values({ no: "X", memo: "x", docNo: "x", userId: 1, postedAt: new Date() }).returning();
      await tx.insert(journalLines).values([{ entryId: e!.id, accountCode: "1000", debit: 100 }, { entryId: e!.id, accountCode: "4000", credit: 99 }]);
    })).rejects.toThrow();
    await expect(db.execute(sql`update journal_lines set debit = debit + 1 where debit > 0`)).rejects.toThrow();
    await booksAgree();
  });
  it("runs payroll once per month", async () => {
    await transact(who.hr, (c) => runPayroll(c, "2026-01"));
    await expect(transact(who.hr, (c) => runPayroll(c, "2026-01"))).rejects.toThrow(/already been run/);
    await booksAgree();
  });
});

describe("sign in", () => {
  it("locks an account after five wrong passwords", async () => {
    expect((await signIn("SALES@shapla.test", DEMO_PASSWORD)).role).toBe("sales");
    for (let i = 0; i < 5; i++) await expect(signIn("sales@shapla.test", "nope")).rejects.toThrow(/do not match/);
    await expect(signIn("sales@shapla.test", DEMO_PASSWORD)).rejects.toThrow(/15 minutes/);
  });
  it("rejects forged and expired sessions", () => {
    const token = seal(1, Date.now() + 1000);
    expect(unseal(token)).toBe(1);
    expect(unseal(token.replace(/^1/, "2"))).toBeNull();
    expect(unseal(seal(1, Date.now() - 1))).toBeNull();
  });
});
