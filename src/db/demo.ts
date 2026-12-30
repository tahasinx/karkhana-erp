import { desc, eq, lte, sql } from "drizzle-orm";
import { hashPassword } from "@/lib/crypto";
import { addDays, isoDate } from "@/lib/format";
import { fromBase } from "@/lib/money";
import type { Role, User } from "@/lib/permissions";
import { ACC, post, transact } from "@/services/context";
import { openOn, payInvoice, setRate, settleVat } from "@/services/money";
import { decideLeave, payPayroll, requestLeave, runPayroll } from "@/services/people";
import { completeWork, createWork, releaseWork } from "@/services/production";
import { approvePurchase, createPurchase, receivePurchase, returnPurchase, type BatchInfo } from "@/services/purchasing";
import { confirmSale, createSale, deliverSale, planSale, returnSale } from "@/services/sales";
import { receive, transfer } from "@/services/stock";
import { accounts, bomLines, currencies, deliveryLines, employees, getDb, invoices, items, leaveRequests, parties, purchaseLines, purchaseOrders, receiptLines, salesLines, users, warehouses, workOrders } from ".";

export const DEMO_PASSWORD = "shapla-demo";
export const DEMO_USERS: { name: string; email: string; role: Role; job: string }[] = [
  { name: "Nusrat Jahan", email: "admin@shapla.test", role: "admin", job: "Managing director" },
  { name: "Imran Kabir", email: "sales@shapla.test", role: "sales", job: "Sales" },
  { name: "Farida Akter", email: "purchasing@shapla.test", role: "purchasing", job: "Purchasing" },
  { name: "Abdul Hannan", email: "production@shapla.test", role: "production", job: "Production" },
  { name: "Sharmin Sultana", email: "accounts@shapla.test", role: "accounts", job: "Accounts" },
  { name: "Rezaul Karim", email: "hr@shapla.test", role: "hr", job: "HR" },
];
const T = 100;

export async function seedChart() {
  await getDb().insert(accounts).values([
    { code: ACC.cash, name: "Cash and bank", type: "asset" },
    { code: ACC.receivable, name: "Receivables from customers", type: "asset" },
    { code: ACC.stock, name: "Stock", type: "asset" },
    { code: ACC.wip, name: "Work in progress", type: "asset" },
    { code: ACC.vatIn, name: "VAT paid on purchases", type: "asset" },
    { code: ACC.payable, name: "Payables to suppliers", type: "liability" },
    { code: ACC.salariesPayable, name: "Salaries payable", type: "liability" },
    { code: ACC.vatOut, name: "VAT charged on sales", type: "liability" },
    { code: ACC.capital, name: "Owner's capital", type: "equity" },
    { code: ACC.sales, name: "Sales", type: "income" },
    { code: ACC.salesReturns, name: "Sales returns", type: "income" },
    { code: ACC.exchange, name: "Exchange gains and losses", type: "income" },
    { code: ACC.cogs, name: "Cost of goods sold", type: "expense" },
    { code: ACC.priceDifference, name: "Purchase price differences", type: "expense" },
    { code: ACC.salaries, name: "Salaries", type: "expense" },
    { code: ACC.labourAbsorbed, name: "Labour charged to products", type: "expense" },
  ]);
  // Example rates. Accounts keeps them current under Money, Currencies.
  await getDb().insert(currencies).values([
    { code: "BDT", name: "Bangladeshi taka", rate: 1_000_000 }, { code: "USD", name: "US dollar", rate: 122_000_000 }, { code: "EUR", name: "Euro", rate: 138_000_000 },
  ]);
}

/** Runs a fictional bicycle factory for ten weeks through the real services, so the books balance. */
export async function seedDemo(now = new Date()) {
  const db = getDb();
  await seedChart();
  const hash = hashPassword(DEMO_PASSWORD);
  const people = await db.insert(users).values(DEMO_USERS.map((u) => ({ name: u.name, email: u.email, role: u.role, passwordHash: hash }))).returning();
  const who = Object.fromEntries(people.map((p) => [p.role, p])) as unknown as Record<Role, User>;

  const [plant, depot] = await db.insert(warehouses).values([
    { name: "Factory store", city: "Gazipur", isFactory: true }, { name: "Port depot", city: "Chattogram" },
  ]).returning();

  const party = await db.insert(parties).values([
    { kind: "customer", name: "Meghna Cycle Store", phone: "01700-000101", city: "Narayanganj", termsDays: 30 },
    { kind: "customer", name: "Rajshahi Two Wheelers", phone: "01700-000102", city: "Rajshahi", termsDays: 45 },
    { kind: "customer", name: "Pedal House", phone: "01700-000103", city: "Chattogram", termsDays: 30 },
    { kind: "customer", name: "Uttara Kids Mart", phone: "01700-000104", city: "Dhaka", termsDays: 15 },
    { kind: "supplier", name: "Dhaka Tube Works", phone: "01700-000201", city: "Tejgaon", termsDays: 30, leadDays: 2 },
    { kind: "supplier", name: "Bengal Rubber", phone: "01700-000202", city: "Gazipur", termsDays: 30, leadDays: 2 },
    { kind: "supplier", name: "Eastern Cycle Parts", phone: "01700-000203", city: "Bangshal", termsDays: 15, leadDays: 3 },
    { kind: "supplier", name: "Ningbo Drivetrain", phone: "+86 000 0204", city: "Ningbo", termsDays: 45, leadDays: 14, currency: "USD", chargesVat: false },
    { kind: "customer", name: "Tallinn Cycle Shop", phone: "+372 000 0105", city: "Tallinn", termsDays: 30, currency: "EUR", chargesVat: false },
  ]).returning();
  const [meghna, rajshahi, pedal, uttara, tubes, rubber, parts, ningbo, tallinn] = party.map((p) => p.id) as [number, number, number, number, number, number, number, number, number];

  const raw = (sku: string, name: string, uom: string, buy: number, supplierId: number, reorderLevel: number) =>
    ({ sku, name, uom, kind: "raw" as const, buyPrice: buy, supplierId, reorderLevel });
  const item = Object.fromEntries((await db.insert(items).values([
    raw("TUBE-28", "Steel tube 28 mm", "cm", 95, tubes, 20000),
    raw("PAINT-EN", "Enamel paint", "ml", 80, tubes, 5000),
    raw("RIM-26", "Rim 26 inch", "pcs", 420 * T, parts, 60),
    raw("RIM-20", "Rim 20 inch", "pcs", 340 * T, parts, 40),
    raw("SPOKE", "Spoke with nipple", "pcs", 4 * T, parts, 2500),
    raw("HUB", "Hub", "pcs", 210 * T, parts, 80),
    raw("TYRE-26", "Tyre and tube 26 inch", "pcs", 520 * T, rubber, 60),
    raw("TYRE-20", "Tyre and tube 20 inch", "pcs", 410 * T, rubber, 40),
    raw("DRIVE", "Crank, chain and pedals", "set", 1150 * T, ningbo, 40),
    raw("BRAKE", "Brake set", "set", 480 * T, ningbo, 40),
    raw("SEAT", "Saddle and post", "pcs", 390 * T, parts, 40),
    raw("BAR", "Handlebar with grips", "pcs", 440 * T, parts, 40),
    { sku: "FRAME-26", name: "Painted frame 26 inch", uom: "pcs", kind: "component" as const, labourCost: 650 * T, reorderLevel: 10 },
    { sku: "FRAME-20", name: "Painted frame 20 inch", uom: "pcs", kind: "component" as const, labourCost: 520 * T, reorderLevel: 8 },
    { sku: "WHEEL-26", name: "Built wheel 26 inch", uom: "pcs", kind: "component" as const, labourCost: 120 * T, reorderLevel: 20 },
    { sku: "WHEEL-20", name: "Built wheel 20 inch", uom: "pcs", kind: "component" as const, labourCost: 110 * T, reorderLevel: 16 },
    { sku: "SHAPLA-26", name: "Shapla Commuter 26", uom: "pcs", kind: "finished" as const, labourCost: 480 * T, salePrice: 12_500 * T, reorderLevel: 10 },
    { sku: "DOEL-26", name: "Doel Cargo 26", uom: "pcs", kind: "finished" as const, labourCost: 620 * T, salePrice: 14_800 * T, reorderLevel: 6 },
    { sku: "TUNTUNI-20", name: "Tuntuni Kids 20", uom: "pcs", kind: "finished" as const, labourCost: 400 * T, salePrice: 9_200 * T, reorderLevel: 8 },
  ]).returning()).map((i) => [i.sku, i])) as Record<string, typeof items.$inferSelect>;
  const id = (sku: string) => item[sku]!.id;

  const recipe = (product: string, uses: Record<string, number>) =>
    Object.entries(uses).map(([c, qty]) => ({ productId: id(product), componentId: id(c), qty }));
  await db.insert(bomLines).values([
    ...recipe("FRAME-26", { "TUBE-28": 480, "PAINT-EN": 220 }),
    ...recipe("FRAME-20", { "TUBE-28": 360, "PAINT-EN": 170 }),
    ...recipe("WHEEL-26", { "RIM-26": 1, SPOKE: 36, HUB: 1, "TYRE-26": 1 }),
    ...recipe("WHEEL-20", { "RIM-20": 1, SPOKE: 28, HUB: 1, "TYRE-20": 1 }),
    ...recipe("SHAPLA-26", { "FRAME-26": 1, "WHEEL-26": 2, DRIVE: 1, BRAKE: 1, SEAT: 1, BAR: 1 }),
    ...recipe("DOEL-26", { "FRAME-26": 1, "WHEEL-26": 2, "TUBE-28": 250, DRIVE: 1, BRAKE: 1, SEAT: 2, BAR: 1 }),
    ...recipe("TUNTUNI-20", { "FRAME-20": 1, "WHEEL-20": 2, DRIVE: 1, BRAKE: 1, SEAT: 1, BAR: 1 }),
  ]);

  const start = addDays(now, -70);
  await transact(who.admin, async (ctx) => {
    const opening = { "TUBE-28": 60000, "PAINT-EN": 26000, "RIM-26": 150, "RIM-20": 70, SPOKE: 7600, HUB: 230, "TYRE-26": 150, "TYRE-20": 70, DRIVE: 95, BRAKE: 95, SEAT: 110, BAR: 95 };
    const lines = Object.entries(opening).map(([sku, qty]) => ({ itemId: id(sku), qty, value: qty * item[sku]!.buyPrice }));
    const value = lines.reduce((s, l) => s + l.value, 0);
    await receive(ctx, lines, plant!.id, "OPENING", "Opening stock");
    await post(ctx, "OPENING", "Opening balances", [
      { account: ACC.cash, debit: 2_800_000 * T }, { account: ACC.stock, debit: value },
      { account: ACC.capital, credit: 2_800_000 * T + value },
    ]);
  }, start);

  const make = async (sku: string, qty: number, day: number, span = 3) => {
    const wo = await transact(who.production, (c) => createWork(c, { productId: id(sku), qty }), addDays(start, day));
    await transact(who.production, (c) => releaseWork(c, wo.id), addDays(start, day + span / 3));
    await transact(who.production, (c) => completeWork(c, wo.id), addDays(start, day + span));
  };
  const rateFor = async (partyId: number) => {
    const [row] = await db.select({ rate: currencies.rate }).from(parties).innerJoin(currencies, eq(currencies.code, parties.currency)).where(eq(parties.id, partyId));
    return row!.rate;
  };
  const sell = async (customerId: number, lines: Record<string, number>, day: number, dueIn: number, warehouseId = plant!.id) => {
    const rate = await rateFor(customerId);
    return transact(who.sales, async (c) => createSale(c, {
      customerId, warehouseId, dueDate: isoDate(addDays(c.at, dueIn)),
      lines: Object.entries(lines).map(([sku, qty]) => ({ itemId: id(sku), qty, unitPrice: fromBase(item[sku]!.salePrice, rate) })),
    }), addDays(start, day));
  };
  const confirm = (orderId: number, day: number) => transact(who.sales, (c) => confirmSale(c, orderId), addDays(start, day));
  const buy = async (supplierId: number, lines: Record<string, number>, day: number) => {
    const rate = await rateFor(supplierId);
    const po = await transact(who.purchasing, (c) => createPurchase(c, {
      supplierId, expectedOn: isoDate(addDays(c.at, 1)), lines: Object.entries(lines).map(([sku, qty]) => ({ itemId: id(sku), qty, unitPrice: fromBase(item[sku]!.buyPrice, rate) })),
    }), addDays(start, day));
    await transact(who.accounts, (c) => approvePurchase(c, po.id), addDays(start, day + 0.3));
    const rows = await db.select().from(purchaseLines).where(eq(purchaseLines.orderId, po.id));
    const paint = rows.find((l) => l.itemId === id("PAINT-EN"));
    const batches: BatchInfo = paint ? new Map([[paint.id, { supplierBatch: `ENM-${100 + day}`, expiresOn: isoDate(addDays(start, day + 75)) }]]) : new Map();
    await transact(who.purchasing, (c) => receivePurchase(c, po.id, undefined, undefined, batches), addDays(start, day + 1));
  };
  /** Pays everything that is at least two weeks old, in both directions. */
  const settle = async (day: number) => {
    const old = await db.select().from(invoices).where(lte(invoices.createdAt, addDays(start, day - 14))).orderBy(invoices.id);
    for (const inv of old) {
      if (openOn(inv) > 0) await transact(who.accounts, (c) => payInvoice(c, inv.id, openOn(inv)), addDays(start, day));
    }
  };

  await make("FRAME-26", 50, 1); await make("WHEEL-26", 100, 2); await make("FRAME-20", 20, 3); await make("WHEEL-20", 40, 4);
  await make("SHAPLA-26", 28, 8); await make("DOEL-26", 14, 10); await make("TUNTUNI-20", 16, 11);
  for (const [customer, lines, day] of [
    [meghna, { "SHAPLA-26": 12, "TUNTUNI-20": 6 }, 13], [pedal, { "DOEL-26": 6 }, 16], [rajshahi, { "SHAPLA-26": 10 }, 22],
  ] as const) {
    const so = await sell(customer, lines, day, 7);
    await confirm(so.id, day); await transact(who.sales, (c) => deliverSale(c, so.id), addDays(start, day + 4));
  }

  const some = (lines: Record<string, number>) => Object.fromEntries(Object.entries(lines).filter(([, qty]) => qty > 0));

  // A weekly rhythm: buy exactly what a batch needs, build it, ship it.
  const batches = [
    [23, 16, 6, 8, meghna], [30, 20, 8, 6, rajshahi], [37, 24, 6, 0, tallinn], [44, 24, 8, 12, uttara], [52, 26, 10, 8, meghna],
  ] as const;
  for (const [day, commuter, cargo, kids, customer] of batches) {
    const big = commuter + cargo, bikes = big + kids;
    await buy(tubes, { "TUBE-28": big * 480 + kids * 360 + cargo * 250, "PAINT-EN": big * 220 + kids * 170 }, day);
    await buy(rubber, some({ "TYRE-26": big * 2, "TYRE-20": kids * 2 }), day);
    await buy(parts, some({
      "RIM-26": big * 2, "RIM-20": kids * 2, SPOKE: big * 72 + kids * 56, HUB: bikes * 2, SEAT: bikes + cargo, BAR: bikes,
    }), day);
    await buy(ningbo, { DRIVE: bikes, BRAKE: bikes }, day);
    for (const [sku, qty] of [["FRAME-26", big], ["FRAME-20", kids], ["WHEEL-26", big * 2], ["WHEEL-20", kids * 2]] as const) if (qty) await make(sku, qty, day + 1.1, 1);
    for (const [sku, qty] of [["SHAPLA-26", commuter], ["DOEL-26", cargo], ["TUNTUNI-20", kids]] as const) if (qty) await make(sku, qty, day + 2.3, 1.5);
    // The export order leaves from the depot at the port.
    const site = customer === tallinn ? depot! : plant!;
    if (site === depot) {
      for (const [sku, qty] of [["SHAPLA-26", commuter], ["DOEL-26", cargo]] as const) {
        await transact(who.production, (c) => transfer(c, { itemId: id(sku), qty, fromId: plant!.id, toId: site.id }), addDays(start, day + 4));
      }
    }
    const so = await sell(customer, some({ "SHAPLA-26": commuter, "DOEL-26": cargo, "TUNTUNI-20": kids }), day + 4, 5, site.id);
    await confirm(so.id, day + 4.1);
    await transact(who.sales, (c) => deliverSale(c, so.id), addDays(start, day + 5));
    if (customer === tallinn) await transact(who.accounts, (c) => setRate(c, "EUR", 141_500_000), addDays(start, day + 5.2));
    await settle(day + 5.5);
  }

  // Two bicycles came back with a bent rim, and a box of saddles went back to the supplier.
  const [sent] = await db.select({ id: deliveryLines.id }).from(deliveryLines).innerJoin(salesLines, eq(salesLines.id, deliveryLines.salesLineId))
    .where(eq(salesLines.itemId, id("SHAPLA-26"))).orderBy(desc(deliveryLines.id)).limit(1);
  await transact(who.sales, (c) => returnSale(c, { deliveryLineId: sent!.id, qty: 2, restock: true, reason: "Bent rim" }), addDays(start, 58.5));
  const [got] = await db.select({ id: receiptLines.id }).from(receiptLines).innerJoin(purchaseLines, eq(purchaseLines.id, receiptLines.purchaseLineId))
    .where(eq(purchaseLines.itemId, id("SEAT"))).orderBy(desc(receiptLines.id)).limit(1);
  try { await transact(who.purchasing, (c) => returnPurchase(c, { receiptLineId: got!.id, qty: 4, reason: "Torn covers" }), addDays(start, 59)); } catch { /* already used */ }

  // Recent weeks: a mix of finished, moving and stuck work.
  const late = await sell(uttara, { "TUNTUNI-20": 8 }, 50, 6);
  await confirm(late.id, 50); await transact(who.sales, (c) => deliverSale(c, late.id), addDays(start, 51));
  const doel = await sell(pedal, { "DOEL-26": 5 }, 60, 9);
  await confirm(doel.id, 60);
  const [firstLine] = await db.select().from(salesLines).where(eq(salesLines.orderId, doel.id));
  await transact(who.sales, (c) => deliverSale(c, doel.id, new Map([[firstLine!.id, 2]])), addDays(start, 61));
  const big = await sell(rajshahi, { "SHAPLA-26": 40, "TUNTUNI-20": 12 }, 64, 14);
  await confirm(big.id, 64); await transact(who.production, (c) => planSale(c, big.id), addDays(start, 65));
  const jobs = await db.select().from(workOrders).where(sql`${workOrders.salesOrderId} = ${big.id}`).orderBy(workOrders.id);
  for (const job of jobs) {
    try { await transact(who.production, (c) => releaseWork(c, job.id), addDays(start, 66)); } catch { /* short of parts, which is the point */ }
  }
  const [firstPo] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.salesOrderId, big.id)).orderBy(purchaseOrders.id).limit(1);
  if (firstPo) await transact(who.accounts, (c) => approvePurchase(c, firstPo.id), addDays(start, 67));
  const next = await sell(meghna, { "SHAPLA-26": 15, "DOEL-26": 4 }, 68, 25);
  await confirm(next.id, 68);
  await sell(uttara, { "TUNTUNI-20": 10 }, 69, 20);

  const staff = await db.insert(employees).values([
    ["Nusrat Jahan", "Managing director", "Management", 120000], ["Imran Kabir", "Sales executive", "Sales", 42000],
    ["Farida Akter", "Purchasing officer", "Purchasing", 40000], ["Abdul Hannan", "Production manager", "Production", 58000],
    ["Sharmin Sultana", "Accountant", "Accounts", 48000], ["Rezaul Karim", "HR officer", "HR", 38000],
    ["Jewel Rana", "Welder", "Production", 26000], ["Moyna Begum", "Wheel builder", "Production", 22000],
    ["Sohel Mia", "Painter", "Production", 23000], ["Liton Das", "Assembler", "Production", 21000],
  ].map(([name, title, department, salary]) => ({
    name: name as string, title: title as string, department: department as string, salary: (salary as number) * T, joinedOn: "2024-02-01",
  }))).returning();
  const lastMonth = isoDate(addDays(new Date(`${isoDate(now).slice(0, 7)}-01T12:00:00+06:00`), -3)).slice(0, 7);
  await transact(who.hr, async (c) => {
    await requestLeave(c, { employeeId: staff[8]!.id, fromDate: `${lastMonth}-10`, toDate: `${lastMonth}-12`, paid: false, reason: "Family event" });
    await requestLeave(c, { employeeId: staff[7]!.id, fromDate: isoDate(addDays(now, 6)), toDate: isoDate(addDays(now, 8)), paid: true, reason: "Annual leave" });
    const [first] = await c.tx.select().from(leaveRequests).orderBy(leaveRequests.id).limit(1);
    await decideLeave(c, first!.id, "approved");
  }, addDays(now, -40));
  const run = await transact(who.hr, (c) => runPayroll(c, lastMonth), now);
  await transact(who.accounts, (c) => payPayroll(c, run.id), now);
  await transact(who.accounts, (c) => settleVat(c, lastMonth), now);
}

export async function wipe() {
  await getDb().execute(sql`truncate users, currencies, warehouses, lots, stock_levels, deliveries, delivery_lines, receipts, receipt_lines, goods_returns, vat_returns, parties, items, bom_lines, stock_moves, sales_orders, sales_lines, purchase_orders,
    purchase_lines, work_orders, invoices, accounts, journal_entries, journal_lines, employees, leave_requests, payroll_runs,
    payroll_lines, counters, audit_log restart identity cascade`);
}
