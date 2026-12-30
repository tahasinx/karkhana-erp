import { sql } from "drizzle-orm";
import {
  bigint, boolean, check, date, index, integer, jsonb, pgEnum, pgTable, primaryKey, serial, text, timestamp, uniqueIndex,
} from "drizzle-orm/pg-core";
import type { Params } from "../lib/i18n/message";

/**
 * Money is stored as whole paisa and quantities as whole base units (pcs, g, cm),
 * so no amount in the system ever passes through floating point storage.
 */
const money = (name: string) => bigint(name, { mode: "number" });
const at = (name: string) => timestamp(name, { withTimezone: true });

export const role = pgEnum("role", ["admin", "sales", "purchasing", "production", "accounts", "hr"]);
export const partyKind = pgEnum("party_kind", ["customer", "supplier"]);
export const itemKind = pgEnum("item_kind", ["raw", "component", "finished"]);
export const soStatus = pgEnum("so_status", ["draft", "confirmed", "delivered", "cancelled"]);
export const poStatus = pgEnum("po_status", ["draft", "approved", "received", "cancelled"]);
export const woStatus = pgEnum("wo_status", ["planned", "released", "completed", "cancelled"]);
export const invoiceKind = pgEnum("invoice_kind", ["receivable", "payable"]);
export const accountType = pgEnum("account_type", ["asset", "liability", "equity", "income", "expense"]);
export const leaveStatus = pgEnum("leave_status", ["pending", "approved", "rejected"]);
export const payrollStatus = pgEnum("payroll_status", ["posted", "paid"]);

/** Rates are taka per unit, times a million. The base currency is always 1,000,000. */
export const currencies = pgTable("currencies", {
  code: text().primaryKey(),
  name: text().notNull(),
  rate: money("rate").notNull(),
}, (t) => [check("rate_positive", sql`${t.rate} > 0`), check("base_rate_fixed", sql`${t.code} <> 'BDT' or ${t.rate} = 1000000`)]);

export const warehouses = pgTable("warehouses", {
  id: serial().primaryKey(),
  name: text().notNull().unique(),
  city: text().notNull(),
  /** Production happens here, and planned purchases are delivered here. */
  isFactory: boolean("is_factory").notNull().default(false),
}, (t) => [uniqueIndex("one_factory").on(t.isFactory).where(sql`${t.isFactory}`)]);

export const users = pgTable("users", {
  id: serial().primaryKey(),
  name: text().notNull(),
  email: text().notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: role().notNull(),
  failedLogins: integer("failed_logins").notNull().default(0),
  lockedUntil: at("locked_until"),
  active: boolean().notNull().default(true),
  /** Sessions started before this moment are no longer valid. */
  passwordChangedAt: at("password_changed_at"),
});

export const parties = pgTable("parties", {
  id: serial().primaryKey(),
  kind: partyKind().notNull(),
  name: text().notNull(),
  phone: text().notNull(),
  city: text().notNull(),
  termsDays: integer("terms_days").notNull().default(30),
  currency: text().notNull().default("BDT").references(() => currencies.code),
  /** False for exports and imports, which carry no domestic VAT. */
  chargesVat: boolean("charges_vat").notNull().default(true),
  /** Suppliers only: days from order to delivery. */
  leadDays: integer("lead_days").notNull().default(3),
  /** Archived records stay in every old document but can no longer be chosen. */
  active: boolean().notNull().default(true),
});

export const items = pgTable("items", {
  id: serial().primaryKey(),
  sku: text().notNull().unique(),
  name: text().notNull(),
  kind: itemKind().notNull(),
  uom: text().notNull(),
  salePrice: money("sale_price").notNull().default(0),
  buyPrice: money("buy_price").notNull().default(0),
  labourCost: money("labour_cost").notNull().default(0),
  /** Basis points: 1500 is 15%. */
  vatRate: integer("vat_rate").notNull().default(1500),
  /** Days one work order takes, for items made here. */
  makeDays: integer("make_days").notNull().default(1),
  supplierId: integer("supplier_id").references(() => parties.id),
  reorderLevel: integer("reorder_level").notNull().default(0),
  qtyOnHand: integer("qty_on_hand").notNull().default(0),
  stockValue: money("stock_value").notNull().default(0),
  active: boolean().notNull().default(true),
}, (t) => [
  check("stock_never_negative", sql`${t.qtyOnHand} >= 0 and ${t.stockValue} >= 0`),
  check("no_value_without_stock", sql`${t.qtyOnHand} > 0 or ${t.stockValue} = 0`),
]);

export const bomLines = pgTable("bom_lines", {
  productId: integer("product_id").notNull().references(() => items.id),
  componentId: integer("component_id").notNull().references(() => items.id),
  qty: integer().notNull(),
}, (t) => [
  primaryKey({ columns: [t.productId, t.componentId] }),
  check("bom_qty_positive", sql`${t.qty} > 0`),
  check("bom_not_itself", sql`${t.productId} <> ${t.componentId}`),
]);

/** A batch: goods that arrived or were made together. All stock belongs to one. */
export const lots = pgTable("lots", {
  id: serial().primaryKey(),
  no: text().notNull().unique(),
  itemId: integer("item_id").notNull().references(() => items.id),
  docNo: text("doc_no").notNull(),
  supplierBatch: text("supplier_batch"),
  expiresOn: date("expires_on"),
  createdAt: at("created_at").notNull(),
}, (t) => [index().on(t.itemId), index().on(t.docNo)]);

export const stockLevels = pgTable("stock_levels", {
  lotId: integer("lot_id").notNull().references(() => lots.id),
  warehouseId: integer("warehouse_id").notNull().references(() => warehouses.id),
  qty: integer().notNull(),
}, (t) => [primaryKey({ columns: [t.lotId, t.warehouseId] }), index().on(t.warehouseId), check("level_never_negative", sql`${t.qty} >= 0`)]);

/** Append-only. An item's on-hand figures always equal the sum of its moves. */
export const stockMoves = pgTable("stock_moves", {
  id: serial().primaryKey(),
  itemId: integer("item_id").notNull().references(() => items.id),
  qty: integer().notNull(),
  value: money("value").notNull(),
  lotId: integer("lot_id").notNull().references(() => lots.id),
  warehouseId: integer("warehouse_id").notNull().references(() => warehouses.id),
  docNo: text("doc_no").notNull(),
  note: text().notNull(),
  noteParams: jsonb("note_params").$type<Params>().notNull().default({}),
  userId: integer("user_id").notNull().references(() => users.id),
  createdAt: at("created_at").notNull(),
}, (t) => [index().on(t.itemId, t.id), index().on(t.lotId), index().on(t.docNo)]);

export const salesOrders = pgTable("sales_orders", {
  id: serial().primaryKey(),
  no: text().notNull().unique(),
  customerId: integer("customer_id").notNull().references(() => parties.id),
  status: soStatus().notNull().default("draft"),
  warehouseId: integer("warehouse_id").notNull().references(() => warehouses.id),
  currency: text().notNull().references(() => currencies.code),
  rate: money("rate").notNull(),
  net: money("net").notNull(),
  vat: money("vat").notNull(),
  total: money("total").notNull(),
  cogs: money("cogs").notNull().default(0),
  dueDate: date("due_date").notNull(),
  /** When planning says the goods can be ready. Later than due_date means the promise is at risk. */
  readyOn: date("ready_on"),
  plannedAt: at("planned_at"),
  createdBy: integer("created_by").notNull().references(() => users.id),
  createdAt: at("created_at").notNull(),
  deliveredAt: at("delivered_at"),
}, (t) => [index().on(t.status)]);

export const salesLines = pgTable("sales_lines", {
  id: serial().primaryKey(),
  orderId: integer("order_id").notNull().references(() => salesOrders.id),
  itemId: integer("item_id").notNull().references(() => items.id),
  qty: integer().notNull(),
  unitPrice: money("unit_price").notNull(),
  vatRate: integer("vat_rate").notNull(),
  delivered: integer().notNull().default(0),
}, (t) => [index().on(t.orderId), check("sales_qty_positive", sql`${t.qty} > 0`), check("not_over_delivered", sql`${t.delivered} between 0 and ${t.qty}`)]);

export const deliveries = pgTable("deliveries", {
  id: serial().primaryKey(),
  no: text().notNull().unique(),
  orderId: integer("order_id").notNull().references(() => salesOrders.id),
  warehouseId: integer("warehouse_id").notNull().references(() => warehouses.id),
  createdAt: at("created_at").notNull(),
}, (t) => [index().on(t.orderId)]);

export const deliveryLines = pgTable("delivery_lines", {
  id: serial().primaryKey(),
  deliveryId: integer("delivery_id").notNull().references(() => deliveries.id),
  salesLineId: integer("sales_line_id").notNull().references(() => salesLines.id),
  qty: integer().notNull(),
  cogs: money("cogs").notNull(),
  returned: integer().notNull().default(0),
}, (t) => [index().on(t.deliveryId), check("not_over_returned", sql`${t.returned} between 0 and ${t.qty}`)]);

export const purchaseOrders = pgTable("purchase_orders", {
  id: serial().primaryKey(),
  no: text().notNull().unique(),
  supplierId: integer("supplier_id").notNull().references(() => parties.id),
  salesOrderId: integer("sales_order_id").references(() => salesOrders.id),
  status: poStatus().notNull().default("draft"),
  warehouseId: integer("warehouse_id").notNull().references(() => warehouses.id),
  currency: text().notNull().references(() => currencies.code),
  rate: money("rate").notNull(),
  net: money("net").notNull(),
  vat: money("vat").notNull(),
  total: money("total").notNull(),
  /** The date the supplier promised. Planning ignores goods that would arrive too late to help. */
  expectedOn: date("expected_on").notNull(),
  createdBy: integer("created_by").notNull().references(() => users.id),
  approvedBy: integer("approved_by").references(() => users.id),
  createdAt: at("created_at").notNull(),
  receivedAt: at("received_at"),
}, (t) => [index().on(t.status)]);

export const purchaseLines = pgTable("purchase_lines", {
  id: serial().primaryKey(),
  orderId: integer("order_id").notNull().references(() => purchaseOrders.id),
  itemId: integer("item_id").notNull().references(() => items.id),
  qty: integer().notNull(),
  unitPrice: money("unit_price").notNull(),
  vatRate: integer("vat_rate").notNull(),
  received: integer().notNull().default(0),
}, (t) => [index().on(t.orderId), check("purchase_qty_positive", sql`${t.qty} > 0`), check("not_over_received", sql`${t.received} between 0 and ${t.qty}`)]);

export const receipts = pgTable("receipts", {
  id: serial().primaryKey(),
  no: text().notNull().unique(),
  orderId: integer("order_id").notNull().references(() => purchaseOrders.id),
  warehouseId: integer("warehouse_id").notNull().references(() => warehouses.id),
  createdAt: at("created_at").notNull(),
}, (t) => [index().on(t.orderId)]);

export const receiptLines = pgTable("receipt_lines", {
  id: serial().primaryKey(),
  receiptId: integer("receipt_id").notNull().references(() => receipts.id),
  purchaseLineId: integer("purchase_line_id").notNull().references(() => purchaseLines.id),
  lotId: integer("lot_id").notNull().references(() => lots.id),
  qty: integer().notNull(),
  returned: integer().notNull().default(0),
}, (t) => [index().on(t.receiptId), check("receipt_not_over_returned", sql`${t.returned} between 0 and ${t.qty}`)]);

export const workOrders = pgTable("work_orders", {
  id: serial().primaryKey(),
  no: text().notNull().unique(),
  productId: integer("product_id").notNull().references(() => items.id),
  salesOrderId: integer("sales_order_id").references(() => salesOrders.id),
  warehouseId: integer("warehouse_id").notNull().references(() => warehouses.id),
  qty: integer().notNull(),
  dueOn: date("due_on").notNull(),
  status: woStatus().notNull().default("planned"),
  materialCost: money("material_cost").notNull().default(0),
  labourCost: money("labour_cost").notNull().default(0),
  createdBy: integer("created_by").notNull().references(() => users.id),
  createdAt: at("created_at").notNull(),
  releasedAt: at("released_at"),
  completedAt: at("completed_at"),
}, (t) => [index().on(t.status), check("work_qty_positive", sql`${t.qty} > 0`)]);

export const invoices = pgTable("invoices", {
  id: serial().primaryKey(),
  no: text().notNull().unique(),
  kind: invoiceKind().notNull(),
  partyId: integer("party_id").notNull().references(() => parties.id),
  salesOrderId: integer("sales_order_id").references(() => salesOrders.id),
  purchaseOrderId: integer("purchase_order_id").references(() => purchaseOrders.id),
  deliveryId: integer("delivery_id").references(() => deliveries.id),
  receiptId: integer("receipt_id").references(() => receipts.id),
  currency: text().notNull().references(() => currencies.code),
  rate: money("rate").notNull(),
  net: money("net").notNull(),
  vat: money("vat").notNull(),
  total: money("total").notNull(),
  paid: money("paid").notNull().default(0),
  credited: money("credited").notNull().default(0),
  /** The same invoice in taka: what was booked, and how much of that has been cleared. */
  baseTotal: money("base_total").notNull(),
  baseSettled: money("base_settled").notNull().default(0),
  dueDate: date("due_date").notNull(),
  createdAt: at("created_at").notNull(),
}, (t) => [
  check("never_oversettled", sql`${t.paid} >= 0 and ${t.credited} >= 0 and ${t.paid} + ${t.credited} <= ${t.total}`),
  check("total_is_net_plus_vat", sql`${t.total} = ${t.net} + ${t.vat}`),
  index().on(t.salesOrderId), index().on(t.purchaseOrderId),
  uniqueIndex("one_invoice_per_delivery").on(t.deliveryId),
  uniqueIndex("one_bill_per_receipt").on(t.receiptId),
]);

/** Goods that came back from a customer or went back to a supplier. */
export const goodsReturns = pgTable("goods_returns", {
  id: serial().primaryKey(),
  no: text().notNull().unique(),
  deliveryLineId: integer("delivery_line_id").references(() => deliveryLines.id),
  receiptLineId: integer("receipt_line_id").references(() => receiptLines.id),
  qty: integer().notNull(),
  restocked: boolean().notNull(),
  reason: text().notNull(),
  /** Credit in the currency of the invoice, VAT included, and its net value in taka. */
  credit: money("credit").notNull(),
  baseNet: money("base_net").notNull(),
  createdAt: at("created_at").notNull(),
}, (t) => [check("return_qty_positive", sql`${t.qty} > 0`), check("return_one_source", sql`num_nonnulls(${t.deliveryLineId}, ${t.receiptLineId}) = 1`)]);

export const vatReturns = pgTable("vat_returns", {
  id: serial().primaryKey(),
  no: text().notNull().unique(),
  month: text().notNull().unique(),
  output: money("output").notNull(),
  input: money("input").notNull(),
  paid: money("paid").notNull(),
  createdAt: at("created_at").notNull(),
});

export const accounts = pgTable("accounts", {
  code: text().primaryKey(),
  name: text().notNull(),
  type: accountType().notNull(),
});

/** Balanced by a deferred constraint trigger (see drizzle/0001_ledger_guards.sql). */
export const journalEntries = pgTable("journal_entries", {
  id: serial().primaryKey(),
  no: text().notNull().unique(),
  memo: text().notNull(),
  memoParams: jsonb("memo_params").$type<Params>().notNull().default({}),
  docNo: text("doc_no").notNull(),
  userId: integer("user_id").notNull().references(() => users.id),
  postedAt: at("posted_at").notNull(),
}, (t) => [index().on(t.docNo), index().on(t.postedAt)]);

export const journalLines = pgTable("journal_lines", {
  id: serial().primaryKey(),
  entryId: integer("entry_id").notNull().references(() => journalEntries.id),
  accountCode: text("account_code").notNull().references(() => accounts.code),
  debit: money("debit").notNull().default(0),
  credit: money("credit").notNull().default(0),
}, (t) => [
  index().on(t.entryId), index().on(t.accountCode),
  check("one_side_only", sql`(${t.debit} > 0 and ${t.credit} = 0) or (${t.credit} > 0 and ${t.debit} = 0)`),
]);

export const employees = pgTable("employees", {
  id: serial().primaryKey(),
  name: text().notNull(),
  title: text().notNull(),
  department: text().notNull(),
  salary: money("salary").notNull(),
  joinedOn: date("joined_on").notNull(),
  /** The last working day, once it is known. */
  leftOn: date("left_on"),
});

export const leaveRequests = pgTable("leave_requests", {
  id: serial().primaryKey(),
  employeeId: integer("employee_id").notNull().references(() => employees.id),
  fromDate: date("from_date").notNull(),
  toDate: date("to_date").notNull(),
  paid: boolean().notNull(),
  reason: text().notNull(),
  status: leaveStatus().notNull().default("pending"),
}, (t) => [check("leave_dates_ordered", sql`${t.toDate} >= ${t.fromDate}`)]);

export const payrollRuns = pgTable("payroll_runs", {
  id: serial().primaryKey(),
  no: text().notNull().unique(),
  month: text().notNull().unique(),
  status: payrollStatus().notNull().default("posted"),
  total: money("total").notNull(),
  createdAt: at("created_at").notNull(),
});

export const payrollLines = pgTable("payroll_lines", {
  runId: integer("run_id").notNull().references(() => payrollRuns.id),
  employeeId: integer("employee_id").notNull().references(() => employees.id),
  gross: money("gross").notNull(),
  unpaidDays: integer("unpaid_days").notNull(),
  deduction: money("deduction").notNull(),
  net: money("net").notNull(),
}, (t) => [primaryKey({ columns: [t.runId, t.employeeId] })]);

export const counters = pgTable("counters", {
  prefix: text().primaryKey(),
  last: integer().notNull(),
});

export const auditLog = pgTable("audit_log", {
  id: serial().primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id),
  docNo: text("doc_no").notNull(),
  action: text().notNull(),
  params: jsonb().$type<Params>().notNull().default({}),
  createdAt: at("created_at").notNull(),
}, (t) => [index().on(t.docNo)]);
