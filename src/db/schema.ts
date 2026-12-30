import { sql } from "drizzle-orm";
import {
  bigint, boolean, check, date, index, integer, pgEnum, pgTable, primaryKey, serial, text, timestamp, uniqueIndex,
} from "drizzle-orm/pg-core";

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

export const users = pgTable("users", {
  id: serial().primaryKey(),
  name: text().notNull(),
  email: text().notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: role().notNull(),
  failedLogins: integer("failed_logins").notNull().default(0),
  lockedUntil: at("locked_until"),
});

export const parties = pgTable("parties", {
  id: serial().primaryKey(),
  kind: partyKind().notNull(),
  name: text().notNull(),
  phone: text().notNull(),
  city: text().notNull(),
  termsDays: integer("terms_days").notNull().default(30),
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
  supplierId: integer("supplier_id").references(() => parties.id),
  reorderLevel: integer("reorder_level").notNull().default(0),
  qtyOnHand: integer("qty_on_hand").notNull().default(0),
  stockValue: money("stock_value").notNull().default(0),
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

/** Append-only. An item's on-hand figures always equal the sum of its moves. */
export const stockMoves = pgTable("stock_moves", {
  id: serial().primaryKey(),
  itemId: integer("item_id").notNull().references(() => items.id),
  qty: integer().notNull(),
  value: money("value").notNull(),
  docNo: text("doc_no").notNull(),
  note: text().notNull(),
  userId: integer("user_id").notNull().references(() => users.id),
  createdAt: at("created_at").notNull(),
}, (t) => [index().on(t.itemId, t.id)]);

export const salesOrders = pgTable("sales_orders", {
  id: serial().primaryKey(),
  no: text().notNull().unique(),
  customerId: integer("customer_id").notNull().references(() => parties.id),
  status: soStatus().notNull().default("draft"),
  total: money("total").notNull(),
  cogs: money("cogs"),
  dueDate: date("due_date").notNull(),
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
}, (t) => [index().on(t.orderId), check("sales_qty_positive", sql`${t.qty} > 0`)]);

export const purchaseOrders = pgTable("purchase_orders", {
  id: serial().primaryKey(),
  no: text().notNull().unique(),
  supplierId: integer("supplier_id").notNull().references(() => parties.id),
  salesOrderId: integer("sales_order_id").references(() => salesOrders.id),
  status: poStatus().notNull().default("draft"),
  total: money("total").notNull(),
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
}, (t) => [index().on(t.orderId), check("purchase_qty_positive", sql`${t.qty} > 0`)]);

export const workOrders = pgTable("work_orders", {
  id: serial().primaryKey(),
  no: text().notNull().unique(),
  productId: integer("product_id").notNull().references(() => items.id),
  salesOrderId: integer("sales_order_id").references(() => salesOrders.id),
  qty: integer().notNull(),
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
  total: money("total").notNull(),
  paid: money("paid").notNull().default(0),
  dueDate: date("due_date").notNull(),
  createdAt: at("created_at").notNull(),
}, (t) => [
  check("never_overpaid", sql`${t.paid} between 0 and ${t.total}`),
  uniqueIndex("one_invoice_per_sale").on(t.salesOrderId),
  uniqueIndex("one_bill_per_purchase").on(t.purchaseOrderId),
]);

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
  createdAt: at("created_at").notNull(),
}, (t) => [index().on(t.docNo)]);
