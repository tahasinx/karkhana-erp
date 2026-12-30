import { eq, sql } from "drizzle-orm";
import { hashPassword } from "@/lib/crypto";
import { addDays, isoDate } from "@/lib/format";
import type { Role, User } from "@/lib/permissions";
import { ACC, post, transact } from "@/services/context";
import { payInvoice } from "@/services/money";
import { decideLeave, payPayroll, requestLeave, runPayroll } from "@/services/people";
import { completeWork, createWork, releaseWork } from "@/services/production";
import { approvePurchase, createPurchase, receivePurchase } from "@/services/purchasing";
import { confirmSale, createSale, deliverSale, planSale } from "@/services/sales";
import { receive } from "@/services/stock";
import { accounts, bomLines, employees, getDb, invoices, items, leaveRequests, parties, purchaseOrders, users, workOrders } from ".";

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
    { code: ACC.payable, name: "Payables to suppliers", type: "liability" },
    { code: ACC.salariesPayable, name: "Salaries payable", type: "liability" },
    { code: ACC.capital, name: "Owner's capital", type: "equity" },
    { code: ACC.sales, name: "Sales", type: "income" },
    { code: ACC.cogs, name: "Cost of goods sold", type: "expense" },
    { code: ACC.salaries, name: "Salaries", type: "expense" },
    { code: ACC.labourAbsorbed, name: "Labour charged to products", type: "expense" },
  ]);
}

/** Runs a fictional bicycle factory for ten weeks through the real services, so the books balance. */
export async function seedDemo(now = new Date()) {
  const db = getDb();
  await seedChart();
  const hash = hashPassword(DEMO_PASSWORD);
  const people = await db.insert(users).values(DEMO_USERS.map((u) => ({ name: u.name, email: u.email, role: u.role, passwordHash: hash }))).returning();
  const who = Object.fromEntries(people.map((p) => [p.role, p])) as unknown as Record<Role, User>;

  const party = await db.insert(parties).values([
    { kind: "customer", name: "Meghna Cycle Store", phone: "01700-000101", city: "Narayanganj", termsDays: 30 },
    { kind: "customer", name: "Rajshahi Two Wheelers", phone: "01700-000102", city: "Rajshahi", termsDays: 45 },
    { kind: "customer", name: "Pedal House", phone: "01700-000103", city: "Chattogram", termsDays: 30 },
    { kind: "customer", name: "Uttara Kids Mart", phone: "01700-000104", city: "Dhaka", termsDays: 15 },
    { kind: "supplier", name: "Dhaka Tube Works", phone: "01700-000201", city: "Tejgaon", termsDays: 30 },
    { kind: "supplier", name: "Bengal Rubber", phone: "01700-000202", city: "Gazipur", termsDays: 30 },
    { kind: "supplier", name: "Eastern Cycle Parts", phone: "01700-000203", city: "Bangshal", termsDays: 15 },
  ]).returning();
  const [meghna, rajshahi, pedal, uttara, tubes, rubber, parts] = party.map((p) => p.id) as [number, number, number, number, number, number, number];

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
    raw("DRIVE", "Crank, chain and pedals", "set", 1150 * T, parts, 40),
    raw("BRAKE", "Brake set", "set", 480 * T, parts, 40),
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
    await receive(ctx, lines, "OPENING", "Opening stock");
    await post(ctx, "OPENING", "Opening balances", [
      { account: ACC.cash, debit: 2_800_000 * T }, { account: ACC.stock, debit: value },
      { account: ACC.capital, credit: 2_800_000 * T + value },
    ]);
  }, start);

  const make = async (sku: string, qty: number, day: number) => {
    const wo = await transact(who.production, (c) => createWork(c, { productId: id(sku), qty }), addDays(start, day));
    await transact(who.production, (c) => releaseWork(c, wo.id), addDays(start, day + 1));
    await transact(who.production, (c) => completeWork(c, wo.id), addDays(start, day + 3));
  };
  const sell = (customerId: number, lines: Record<string, number>, day: number, dueIn: number) =>
    transact(who.sales, async (c) => createSale(c, {
      customerId, dueDate: isoDate(addDays(c.at, dueIn)),
      lines: Object.entries(lines).map(([sku, qty]) => ({ itemId: id(sku), qty, unitPrice: item[sku]!.salePrice })),
    }), addDays(start, day));
  const confirm = (orderId: number, day: number) => transact(who.sales, (c) => confirmSale(c, orderId), addDays(start, day));
  const buy = async (supplierId: number, lines: Record<string, number>, day: number) => {
    const po = await transact(who.purchasing, (c) => createPurchase(c, {
      supplierId, lines: Object.entries(lines).map(([sku, qty]) => ({ itemId: id(sku), qty, unitPrice: item[sku]!.buyPrice })),
    }), addDays(start, day));
    await transact(who.accounts, (c) => approvePurchase(c, po.id), addDays(start, day + 1));
    await transact(who.purchasing, (c) => receivePurchase(c, po.id), addDays(start, day + 5));
  };
  const settle = async (share: number, day: number, kind: "receivable" | "payable") => {
    for (const inv of await db.select().from(invoices).where(eq(invoices.kind, kind))) {
      const amount = Math.floor((inv.total - inv.paid) * share);
      if (amount > 0) await transact(who.accounts, (c) => payInvoice(c, inv.id, amount), addDays(start, day));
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
  await buy(parts, { "RIM-26": 60, HUB: 60, SPOKE: 2200, DRIVE: 20 }, 28);
  await buy(rubber, { "TYRE-26": 60 }, 29);
  await settle(1, 40, "receivable"); await settle(1, 42, "payable");

  const staff = await db.insert(employees).values([
    ["Nusrat Jahan", "Managing director", "Management", 45000], ["Imran Kabir", "Sales executive", "Sales", 24000],
    ["Farida Akter", "Purchasing officer", "Purchasing", 23000], ["Abdul Hannan", "Production manager", "Production", 34000],
    ["Sharmin Sultana", "Accountant", "Accounts", 27000], ["Rezaul Karim", "HR officer", "HR", 22000],
    ["Jewel Rana", "Welder", "Production", 18000], ["Moyna Begum", "Wheel builder", "Production", 15000],
    ["Sohel Mia", "Painter", "Production", 16000], ["Liton Das", "Assembler", "Production", 15000],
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

  // Recent weeks: a mix of finished, moving and stuck work.
  const late = await sell(uttara, { "TUNTUNI-20": 8 }, 48, 6);
  await confirm(late.id, 48); await transact(who.sales, (c) => deliverSale(c, late.id), addDays(start, 51));
  const doel = await sell(pedal, { "DOEL-26": 5 }, 60, 9);
  await confirm(doel.id, 60);
  const big = await sell(rajshahi, { "SHAPLA-26": 40, "TUNTUNI-20": 12 }, 64, 18);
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
}

export async function wipe() {
  await getDb().execute(sql`truncate users, parties, items, bom_lines, stock_moves, sales_orders, sales_lines, purchase_orders,
    purchase_lines, work_orders, invoices, accounts, journal_entries, journal_lines, employees, leave_requests, payroll_runs,
    payroll_lines, counters, audit_log restart identity cascade`);
}
