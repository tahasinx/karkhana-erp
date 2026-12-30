import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { deliveryLines, employees, getDb, getPool, invoices, items, journalEntries, journalLines, lots, parties, payrollLines, purchaseLines, purchaseOrders, receiptLines, receipts, salesLines, salesOrders, stockLevels, users, warehouses, workOrders } from "@/db";
import { DEMO_PASSWORD, seedDemo, wipe } from "@/db/demo";
import { seal, unseal } from "@/lib/crypto";
import type { Role, User } from "@/lib/permissions";
import { signIn } from "@/services/auth";
import { transact } from "@/services/context";
import { balances, openOn, payInvoice, reconcile, setRate, settleVat } from "@/services/money";
import { runPayroll } from "@/services/people";
import { openBalances } from "@/services/queries";
import { completeWork, releaseWork } from "@/services/production";
import { approvePurchase, createPurchase, receivePurchase, returnPurchase } from "@/services/purchasing";
import { addUser, changeOwnPassword, changeUser, saveContact, saveEmployee, saveItem, saveRecipe, setContactActive, setItemActive, setUserActive, type ItemInput } from "@/services/records";
import { confirmSale, createSale, deliverSale, planSale, returnSale } from "@/services/sales";
import { issue, receive, sum, transfer } from "@/services/stock";

if (!process.env.DATABASE_URL?.includes("test")) throw new Error("Tests erase data. Point DATABASE_URL at a database with 'test' in its name.");
const db = getDb();
let who: Record<Role, User>;
let store: { id: number; name: string }, depot: { id: number; name: string };
const bySku = async (sku: string) => (await db.select().from(items).where(eq(items.sku, sku)))[0]!;
const booksAgree = async () => expect((await reconcile()).filter((c) => !c.ok)).toEqual([]);

beforeEach(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  await wipe();
  await seedDemo();
  who = Object.fromEntries((await db.select().from(users)).map((u) => [u.role, u])) as unknown as Record<Role, User>;
  [store, depot] = (await db.select().from(warehouses).orderBy(warehouses.id)) as unknown as [typeof store, typeof depot];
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
    const open = async () => (await db.select().from(workOrders)).length + (await db.select().from(purchaseOrders)).length;
    const planned = await open();
    await transact(who.production, (c) => planSale(c, so.id));
    expect(await open()).toBe(planned);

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
    expect(inv!.net).toBe(30 * bike.salePrice);
    expect(inv!.vat).toBe((30 * bike.salePrice * 15) / 100);
    await transact(who.accounts, (c) => payInvoice(c, inv!.id, inv!.total));
    await expect(transact(who.accounts, (c) => payInvoice(c, inv!.id, 1))).rejects.toThrow(/still open/);
    const [done] = await db.select().from(salesOrders).where(eq(salesOrders.id, so.id));
    expect(done!.cogs).toBeGreaterThan(0);
    expect(done!.cogs).toBeLessThan(done!.net);
    await booksAgree();
  });
});

describe("warehouses and batches", () => {
  it("moves stock without changing its value, and ships only from the order's own warehouse", async () => {
    const bike = await bySku("DOEL-26");
    const [so] = [await transact(who.sales, (c) => createSale(c, { customerId: 1, warehouseId: depot.id, dueDate: "2027-03-01", lines: [{ itemId: bike.id, qty: 2, unitPrice: 100 }] }))];
    await transact(who.sales, (c) => confirmSale(c, so!.id));
    await expect(transact(who.sales, (c) => deliverSale(c, so!.id))).rejects.toThrow(/Not enough stock in Port depot/);
    await transact(who.production, (c) => transfer(c, { itemId: bike.id, qty: 2, fromId: store.id, toId: depot.id }));
    expect(await bySku("DOEL-26")).toEqual(bike);
    await transact(who.sales, (c) => deliverSale(c, so!.id));
    await booksAgree();
  });
  it("uses the batch that expires first and never an expired one", async () => {
    const [glue] = await db.insert(items).values({ sku: "GLUE", name: "Glue", kind: "raw", uom: "ml" }).returning();
    const add = (qty: number, expiresOn: string) => transact(who.admin, (c) => receive(c, [{ itemId: glue!.id, qty, value: qty * 10, expiresOn }], store.id, "T", "in"));
    const [late] = await add(10, "2999-01-01"); const [soon] = await add(10, "2998-01-01"); const [gone] = await add(10, "2020-01-01");
    await transact(who.admin, (c) => issue(c, [{ itemId: glue!.id, qty: 15 }], store, "T", "out"));
    const left = new Map((await db.select().from(stockLevels)).map((l) => [l.lotId, l.qty]));
    expect([left.get(soon!), left.get(late!), left.get(gone!)]).toEqual([0, 5, 10]);
    await expect(transact(who.admin, (c) => issue(c, [{ itemId: glue!.id, qty: 6 }], store, "T", "out"))).rejects.toThrow(/Not enough/);
  });
});

describe("partial deliveries, returns and VAT", () => {
  it("ships in parts, takes goods back, and credits to the paisa", async () => {
    const bike = await bySku("DOEL-26");
    const so = await transact(who.sales, (c) => createSale(c, { customerId: 1, dueDate: "2027-03-01", lines: [{ itemId: bike.id, qty: 4, unitPrice: 33333 }] }));
    await transact(who.sales, (c) => confirmSale(c, so.id));
    const [line] = await db.select().from(salesLines).where(eq(salesLines.orderId, so.id));
    const part = (qty: number, seen: number) => transact(who.sales, (c) => deliverSale(c, so.id, new Map([[line!.id, qty]]), seen));
    await expect(part(5, 0)).rejects.toThrow(/still open/);
    await part(3, 0);
    await expect(part(1, 0)).rejects.toThrow(/since you opened/);
    expect((await db.select().from(salesOrders).where(eq(salesOrders.id, so.id)))[0]!.status).toBe("confirmed");
    await part(1, 3);
    expect((await db.select().from(salesOrders).where(eq(salesOrders.id, so.id)))[0]!.status).toBe("delivered");
    await booksAgree();

    const [inv] = await db.select().from(invoices).where(eq(invoices.salesOrderId, so.id)).orderBy(invoices.id);
    await transact(who.accounts, (c) => payInvoice(c, inv!.id, inv!.total - 100));
    const [shipped] = await db.select().from(deliveryLines).where(eq(deliveryLines.salesLineId, line!.id)).orderBy(deliveryLines.id);
    const back = (qty: number, restock: boolean) => transact(who.sales, (c) => returnSale(c, { deliveryLineId: shipped!.id, qty, restock, reason: "test" }));
    const stock = (await bySku("DOEL-26")).qtyOnHand;
    await back(1, true); await back(1, false); await back(1, true);
    await expect(back(1, true)).rejects.toThrow(/can still come back/);
    expect((await bySku("DOEL-26")).qtyOnHand).toBe(stock + 2);
    const [after] = await db.select().from(invoices).where(eq(invoices.id, inv!.id));
    expect(after).toMatchObject({ paid: 0, credited: inv!.total, baseSettled: inv!.baseTotal });
    await booksAgree();
  });
  it("receives in parts and returns a batch to the supplier", async () => {
    const seat = await bySku("SEAT");
    const po = await transact(who.purchasing, (c) => createPurchase(c, { supplierId: 7, lines: [{ itemId: seat.id, qty: 10, unitPrice: 45001 }] }));
    await transact(who.accounts, (c) => approvePurchase(c, po.id));
    const [line] = await db.select().from(purchaseLines).where(eq(purchaseLines.orderId, po.id));
    await transact(who.purchasing, (c) => receivePurchase(c, po.id, new Map([[line!.id, 4]]), 0, new Map([[line!.id, { supplierBatch: "B7" }]])));
    const [got] = await db.select({ rl: receiptLines, lot: lots }).from(receiptLines).innerJoin(receipts, eq(receipts.id, receiptLines.receiptId)).innerJoin(lots, eq(lots.id, receiptLines.lotId)).where(eq(receipts.orderId, po.id));
    expect(got!.lot.supplierBatch).toBe("B7");
    await transact(who.purchasing, (c) => returnPurchase(c, { receiptLineId: got!.rl.id, qty: 4, reason: "test" }));
    const [bill] = await db.select().from(invoices).where(eq(invoices.purchaseOrderId, po.id));
    expect(openOn(bill!)).toBe(0);
    await booksAgree();
  });
  it("settles a month of VAT once and clears both accounts for it", async () => {
    await expect(transact(who.accounts, (c) => settleVat(c, new Date().toISOString().slice(0, 7)))).rejects.toThrow(/has ended/);
    const later = new Date(Date.now() + 45 * 86_400_000);
    const month = new Date(Date.now()).toISOString().slice(0, 7);
    const settle = () => transact(who.accounts, (c) => settleVat(c, month), later);
    await settle();
    await expect(settle()).rejects.toThrow(/already settled/);
    const net = (code: string, all: { code: string; net: number }[]) => all.find((b) => b.code === code)!.net;
    expect(net("2200", await balances())).toBe(0);
    await booksAgree();
  });
});

describe("currencies", () => {
  it("books the exchange difference and still clears the invoice exactly", async () => {
    const bike = await bySku("DOEL-26");
    const [shop] = await db.select().from(parties).where(eq(parties.currency, "EUR"));
    const so = await transact(who.sales, (c) => createSale(c, { customerId: shop!.id, dueDate: "2027-03-01", lines: [{ itemId: bike.id, qty: 1, unitPrice: 10_333 }] }));
    await transact(who.sales, (c) => confirmSale(c, so.id));
    await transact(who.sales, (c) => deliverSale(c, so.id));
    const [inv] = await db.select().from(invoices).where(eq(invoices.salesOrderId, so.id));
    expect(inv).toMatchObject({ currency: "EUR", vat: 0, total: 10_333 });
    const fx = async () => (await balances()).find((b) => b.code === "4900")!.net;
    const before = await fx();
    await transact(who.accounts, (c) => setRate(c, "EUR", inv!.rate + 2_000_000));
    for (const amount of [3_333, 3_500, 3_500]) await transact(who.accounts, (c) => payInvoice(c, inv!.id, amount));
    expect(await fx()).toBeGreaterThan(before + 20_600);
    expect((await db.select().from(invoices).where(eq(invoices.id, inv!.id)))[0]!.baseSettled).toBe(inv!.baseTotal);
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
      transact(who.admin, (c) => issue(c, [{ itemId: seat.id, qty: each }], store, "T", "test"))));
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
    await transact(who.admin, (c) => receive(c, [{ itemId: part!.id, qty: 3, value: 100 }], store.id, "T", "in"));
    const costs = [];
    for (let i = 0; i < 3; i++) costs.push(sum(await transact(who.admin, (c) => issue(c, [{ itemId: part!.id, qty: 1 }], store, "T", "out"))));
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

describe("records", () => {
  const item = (part: Partial<ItemInput>): ItemInput => ({ sku: "NEW-1", name: "New thing", kind: "raw", uom: "pcs", vatRate: 1500, reorderLevel: 0, salePrice: 0, buyPrice: 5_000, labourCost: 0, makeDays: 1, supplierId: 7, ...part });

  it("takes a brand new customer, product and recipe all the way to a delivery", async () => {
    const customer = await transact(who.sales, (c) => saveContact(c, null, { kind: "customer", name: "Khulna Riders", phone: "01700-000199", city: "Khulna", termsDays: 10, leadDays: 0, currency: "BDT", chargesVat: true }));
    const part = await transact(who.purchasing, (c) => saveItem(c, null, item({ sku: "BELL", name: "Bell" })));
    const bike = await transact(who.production, (c) => saveItem(c, null, item({ sku: "MOYNA-26", name: "Moyna 26", kind: "finished", salePrice: 1_000_000, supplierId: null })));
    await transact(who.production, (c) => saveRecipe(c, bike.id, [{ componentId: part.id, qty: 2 }]));
    const so = await transact(who.sales, (c) => createSale(c, { customerId: customer.id, dueDate: "2027-03-01", lines: [{ itemId: bike.id, qty: 3, unitPrice: 1_000_000 }] }));
    await transact(who.sales, (c) => confirmSale(c, so.id));
    await transact(who.production, (c) => planSale(c, so.id));
    const [po] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.salesOrderId, so.id));
    const [wo] = await db.select().from(workOrders).where(eq(workOrders.salesOrderId, so.id));
    expect(wo).toMatchObject({ productId: bike.id, qty: 3 });
    await transact(who.accounts, (c) => approvePurchase(c, po!.id));
    await transact(who.purchasing, (c) => receivePurchase(c, po!.id));
    await transact(who.production, (c) => releaseWork(c, wo!.id));
    await transact(who.production, (c) => completeWork(c, wo!.id));
    await expect(transact(who.sales, (c) => setContactActive(c, customer.id, false))).rejects.toThrow(/open orders/);
    await transact(who.sales, (c) => deliverSale(c, so.id));
    await booksAgree();
  });
  it("adds up what each contact still owes", async () => {
    const all = [...(await openBalances()).values()].reduce((a, b) => a + b, 0);
    const [r, p] = ["1100", "2000"].map(async (code) => (await balances()).find((b) => b.code === code)!.net);
    expect(all).toBeGreaterThan(0);
    expect(all).toBe((await r!) + (await p!));
  });
  it("refuses a recipe that loops through another item", async () => {
    const frame = await bySku("FRAME-26"), wheel = await bySku("WHEEL-26");
    await transact(who.production, (c) => saveRecipe(c, frame.id, [{ componentId: wheel.id, qty: 1 }]));
    await expect(transact(who.production, (c) => saveRecipe(c, wheel.id, [{ componentId: frame.id, qty: 1 }]))).rejects.toThrow(/containing itself/);
    await expect(transact(who.purchasing, (c) => saveRecipe(c, wheel.id, [{ componentId: frame.id, qty: 1 }]))).rejects.toThrow(/role does not allow/);
  });
  it("protects history: used units stay, stocked items stay, archived ones cannot be ordered", async () => {
    const tube = await bySku("TUBE-28");
    const same = item({ sku: tube.sku, name: tube.name, uom: "cm", supplierId: tube.supplierId, buyPrice: tube.buyPrice });
    await expect(transact(who.purchasing, (c) => saveItem(c, tube.id, { ...same, uom: "pcs" }))).rejects.toThrow(/cannot change/);
    await expect(transact(who.purchasing, (c) => saveItem(c, null, { ...same, sku: "tube-28" }))).rejects.toThrow(/already in use/);
    await expect(transact(who.purchasing, (c) => setItemActive(c, tube.id, false))).rejects.toThrow(/still in stock/);
    await expect(transact(who.purchasing, (c) => setContactActive(c, 7, false))).rejects.toThrow();
    const spare = await transact(who.purchasing, (c) => saveItem(c, null, item({})));
    await transact(who.purchasing, (c) => setItemActive(c, spare.id, false));
    await expect(transact(who.purchasing, (c) => createPurchase(c, { supplierId: 7, lines: [{ itemId: spare.id, qty: 1, unitPrice: 100 }] }))).rejects.toThrow();
  });
  it("pays someone only for the days between joining and leaving", async () => {
    const e = await transact(who.hr, (c) => saveEmployee(c, null, { name: "Temp", title: "Welder", department: "Production", salary: 3_100_000, joinedOn: "2026-01-11", leftOn: "2026-01-20" }));
    const run = await transact(who.hr, (c) => runPayroll(c, "2026-01"));
    const [line] = (await db.select().from(payrollLines).where(eq(payrollLines.employeeId, e.id)));
    expect(line).toMatchObject({ runId: run.id, unpaidDays: 21, net: 1_000_000 });
    await transact(who.hr, (c) => runPayroll(c, "2026-02"));
    expect(await db.select().from(payrollLines).where(eq(payrollLines.employeeId, e.id))).toHaveLength(1);
    expect((await db.select().from(employees)).length).toBe(11);
  });
  it("manages users without letting anyone lock themselves out", async () => {
    const add = (password: string) => transact(who.admin, (c) => addUser(c, { name: "Nadia", email: "Nadia@Example.test", role: "sales", password }));
    await expect(add("short")).rejects.toThrow(/10 characters/);
    const nadia = await add("a long password");
    await expect(add("a long password")).rejects.toThrow(/already signs in/);
    await expect(transact(who.hr, (c) => setUserActive(c, nadia.id, false))).rejects.toThrow(/role does not allow/);
    await expect(transact(who.admin, (c) => changeUser(c, who.admin.id, { role: "sales", password: "" }))).rejects.toThrow(/your own role/);
    await transact(who.admin, (c) => changeUser(c, nadia.id, { role: "accounts", password: "" }));
    expect((await signIn("nadia@example.test", "a long password")).role).toBe("accounts");
    await expect(transact(nadia, (c) => changeOwnPassword(c, "wrong", "another password"))).rejects.toThrow(/current password/);
    await transact(nadia, (c) => changeOwnPassword(c, "a long password", "another password"));
    await expect(signIn("nadia@example.test", "a long password")).rejects.toThrow(/do not match/);
    await transact(who.admin, (c) => setUserActive(c, nadia.id, false));
    await expect(signIn("nadia@example.test", "another password")).rejects.toThrow(/do not match/);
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
    expect(unseal(token)?.userId).toBe(1);
    expect(unseal(token.replace(/^1/, "2"))).toBeNull();
    expect(unseal(seal(1, Date.now() - 1))).toBeNull();
  });
});
