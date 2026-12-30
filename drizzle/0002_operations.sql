CREATE TABLE "currencies" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"rate" bigint NOT NULL,
	CONSTRAINT "rate_positive" CHECK ("currencies"."rate" > 0),
	CONSTRAINT "base_rate_fixed" CHECK ("currencies"."code" <> 'BDT' or "currencies"."rate" = 1000000)
);
--> statement-breakpoint
CREATE TABLE "deliveries" (
	"id" serial PRIMARY KEY NOT NULL,
	"no" text NOT NULL,
	"order_id" integer NOT NULL,
	"warehouse_id" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "deliveries_no_unique" UNIQUE("no")
);
--> statement-breakpoint
CREATE TABLE "delivery_lines" (
	"id" serial PRIMARY KEY NOT NULL,
	"delivery_id" integer NOT NULL,
	"sales_line_id" integer NOT NULL,
	"qty" integer NOT NULL,
	"cogs" bigint NOT NULL,
	"returned" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "not_over_returned" CHECK ("delivery_lines"."returned" between 0 and "delivery_lines"."qty")
);
--> statement-breakpoint
CREATE TABLE "goods_returns" (
	"id" serial PRIMARY KEY NOT NULL,
	"no" text NOT NULL,
	"delivery_line_id" integer,
	"receipt_line_id" integer,
	"qty" integer NOT NULL,
	"restocked" boolean NOT NULL,
	"reason" text NOT NULL,
	"credit" bigint NOT NULL,
	"base_net" bigint NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "goods_returns_no_unique" UNIQUE("no"),
	CONSTRAINT "return_qty_positive" CHECK ("goods_returns"."qty" > 0),
	CONSTRAINT "return_one_source" CHECK (num_nonnulls("goods_returns"."delivery_line_id", "goods_returns"."receipt_line_id") = 1)
);
--> statement-breakpoint
CREATE TABLE "lots" (
	"id" serial PRIMARY KEY NOT NULL,
	"no" text NOT NULL,
	"item_id" integer NOT NULL,
	"doc_no" text NOT NULL,
	"supplier_batch" text,
	"expires_on" date,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "lots_no_unique" UNIQUE("no")
);
--> statement-breakpoint
CREATE TABLE "receipt_lines" (
	"id" serial PRIMARY KEY NOT NULL,
	"receipt_id" integer NOT NULL,
	"purchase_line_id" integer NOT NULL,
	"lot_id" integer NOT NULL,
	"qty" integer NOT NULL,
	"returned" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "receipt_not_over_returned" CHECK ("receipt_lines"."returned" between 0 and "receipt_lines"."qty")
);
--> statement-breakpoint
CREATE TABLE "receipts" (
	"id" serial PRIMARY KEY NOT NULL,
	"no" text NOT NULL,
	"order_id" integer NOT NULL,
	"warehouse_id" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "receipts_no_unique" UNIQUE("no")
);
--> statement-breakpoint
CREATE TABLE "stock_levels" (
	"lot_id" integer NOT NULL,
	"warehouse_id" integer NOT NULL,
	"qty" integer NOT NULL,
	CONSTRAINT "stock_levels_lot_id_warehouse_id_pk" PRIMARY KEY("lot_id","warehouse_id"),
	CONSTRAINT "level_never_negative" CHECK ("stock_levels"."qty" >= 0)
);
--> statement-breakpoint
CREATE TABLE "vat_returns" (
	"id" serial PRIMARY KEY NOT NULL,
	"no" text NOT NULL,
	"month" text NOT NULL,
	"output" bigint NOT NULL,
	"input" bigint NOT NULL,
	"paid" bigint NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "vat_returns_no_unique" UNIQUE("no"),
	CONSTRAINT "vat_returns_month_unique" UNIQUE("month")
);
--> statement-breakpoint
CREATE TABLE "warehouses" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"city" text NOT NULL,
	"is_factory" boolean DEFAULT false NOT NULL,
	CONSTRAINT "warehouses_name_unique" UNIQUE("name")
);
--> statement-breakpoint
ALTER TABLE "invoices" DROP CONSTRAINT "never_overpaid";
--> statement-breakpoint
DROP INDEX "one_invoice_per_sale";
--> statement-breakpoint
DROP INDEX "one_bill_per_purchase";
--> statement-breakpoint
ALTER TABLE "sales_orders" ALTER COLUMN "cogs" SET DEFAULT 0;
--> statement-breakpoint
ALTER TABLE "audit_log" ADD COLUMN "params" jsonb DEFAULT '{}'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "delivery_id" integer;
--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "receipt_id" integer;
--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "currency" text;
--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "rate" bigint;
--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "net" bigint;
--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "vat" bigint;
--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "credited" bigint DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "base_total" bigint;
--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "base_settled" bigint DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "vat_rate" integer DEFAULT 1500 NOT NULL;
--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "make_days" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "journal_entries" ADD COLUMN "memo_params" jsonb DEFAULT '{}'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "parties" ADD COLUMN "currency" text DEFAULT 'BDT' NOT NULL;
--> statement-breakpoint
ALTER TABLE "parties" ADD COLUMN "charges_vat" boolean DEFAULT true NOT NULL;
--> statement-breakpoint
ALTER TABLE "parties" ADD COLUMN "lead_days" integer DEFAULT 3 NOT NULL;
--> statement-breakpoint
ALTER TABLE "purchase_lines" ADD COLUMN "vat_rate" integer;
--> statement-breakpoint
ALTER TABLE "purchase_lines" ADD COLUMN "received" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD COLUMN "warehouse_id" integer;
--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD COLUMN "currency" text;
--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD COLUMN "rate" bigint;
--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD COLUMN "net" bigint;
--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD COLUMN "vat" bigint;
--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD COLUMN "expected_on" date;
--> statement-breakpoint
ALTER TABLE "sales_lines" ADD COLUMN "vat_rate" integer;
--> statement-breakpoint
ALTER TABLE "sales_lines" ADD COLUMN "delivered" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "sales_orders" ADD COLUMN "warehouse_id" integer;
--> statement-breakpoint
ALTER TABLE "sales_orders" ADD COLUMN "currency" text;
--> statement-breakpoint
ALTER TABLE "sales_orders" ADD COLUMN "rate" bigint;
--> statement-breakpoint
ALTER TABLE "sales_orders" ADD COLUMN "net" bigint;
--> statement-breakpoint
ALTER TABLE "sales_orders" ADD COLUMN "vat" bigint;
--> statement-breakpoint
ALTER TABLE "sales_orders" ADD COLUMN "ready_on" date;
--> statement-breakpoint
ALTER TABLE "stock_moves" ADD COLUMN "lot_id" integer;
--> statement-breakpoint
ALTER TABLE "stock_moves" ADD COLUMN "warehouse_id" integer;
--> statement-breakpoint
ALTER TABLE "stock_moves" ADD COLUMN "note_params" jsonb DEFAULT '{}'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "work_orders" ADD COLUMN "warehouse_id" integer;
--> statement-breakpoint
ALTER TABLE "work_orders" ADD COLUMN "due_on" date;
--> statement-breakpoint
-- Bring existing documents over: one factory warehouse, one batch per item, taka, no VAT.
INSERT INTO currencies (code, name, rate) VALUES ('BDT', 'Bangladeshi taka', 1000000);
--> statement-breakpoint
INSERT INTO warehouses (name, city, is_factory) SELECT 'Factory store', '', true WHERE EXISTS (SELECT 1 FROM items);
--> statement-breakpoint
INSERT INTO accounts (code, name, type) SELECT v.code, v.name, v.type::account_type FROM (VALUES
  ('1300', 'VAT paid on purchases', 'asset'), ('2200', 'VAT charged on sales', 'liability'), ('4100', 'Sales returns', 'income'),
  ('4900', 'Exchange gains and losses', 'income'), ('5100', 'Purchase price differences', 'expense')) v(code, name, type) WHERE EXISTS (SELECT 1 FROM accounts);
--> statement-breakpoint
INSERT INTO lots (no, item_id, doc_no, created_at) SELECT 'LOT-OLD-' || id, id, 'OPENING', now() FROM items;
--> statement-breakpoint
INSERT INTO stock_levels (lot_id, warehouse_id, qty) SELECT l.id, w.id, i.qty_on_hand FROM lots l JOIN items i ON i.id = l.item_id CROSS JOIN warehouses w;
--> statement-breakpoint
ALTER TABLE stock_moves DISABLE TRIGGER stock_moves_append_only;
--> statement-breakpoint
UPDATE stock_moves m SET lot_id = l.id, warehouse_id = (SELECT id FROM warehouses) FROM lots l WHERE l.item_id = m.item_id;
--> statement-breakpoint
ALTER TABLE stock_moves ENABLE TRIGGER stock_moves_append_only;
--> statement-breakpoint
UPDATE sales_orders SET cogs = coalesce(cogs, 0), currency = 'BDT', rate = 1000000, net = total, vat = 0, warehouse_id = (SELECT id FROM warehouses);
--> statement-breakpoint
UPDATE purchase_orders SET currency = 'BDT', rate = 1000000, net = total, vat = 0, warehouse_id = (SELECT id FROM warehouses), expected_on = (created_at AT TIME ZONE 'Asia/Dhaka')::date + 3;
--> statement-breakpoint
UPDATE work_orders SET warehouse_id = (SELECT id FROM warehouses), due_on = (created_at AT TIME ZONE 'Asia/Dhaka')::date + 3;
--> statement-breakpoint
UPDATE sales_lines l SET vat_rate = 0, delivered = CASE WHEN o.status = 'delivered' THEN l.qty ELSE 0 END FROM sales_orders o WHERE o.id = l.order_id;
--> statement-breakpoint
UPDATE purchase_lines l SET vat_rate = 0, received = CASE WHEN o.status = 'received' THEN l.qty ELSE 0 END FROM purchase_orders o WHERE o.id = l.order_id;
--> statement-breakpoint
INSERT INTO deliveries (no, order_id, warehouse_id, created_at) SELECT no, id, warehouse_id, delivered_at FROM sales_orders WHERE status = 'delivered';
--> statement-breakpoint
INSERT INTO delivery_lines (delivery_id, sales_line_id, qty, cogs) SELECT d.id, l.id, l.qty,
  (SELECT coalesce(-sum(m.value), 0) FROM stock_moves m WHERE m.doc_no = d.no AND m.item_id = l.item_id) FROM deliveries d JOIN sales_lines l ON l.order_id = d.order_id;
--> statement-breakpoint
INSERT INTO receipts (no, order_id, warehouse_id, created_at) SELECT no, id, warehouse_id, received_at FROM purchase_orders WHERE status = 'received';
--> statement-breakpoint
INSERT INTO receipt_lines (receipt_id, purchase_line_id, lot_id, qty) SELECT r.id, l.id, t.id, l.qty FROM receipts r JOIN purchase_lines l ON l.order_id = r.order_id JOIN lots t ON t.item_id = l.item_id;
--> statement-breakpoint
UPDATE invoices i SET currency = 'BDT', rate = 1000000, net = total, vat = 0, base_total = total, base_settled = paid,
  delivery_id = (SELECT id FROM deliveries d WHERE d.order_id = i.sales_order_id), receipt_id = (SELECT id FROM receipts r WHERE r.order_id = i.purchase_order_id);
--> statement-breakpoint
ALTER TABLE "sales_orders" ALTER COLUMN "cogs" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "invoices" ALTER COLUMN "currency" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "invoices" ALTER COLUMN "rate" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "invoices" ALTER COLUMN "net" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "invoices" ALTER COLUMN "vat" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "invoices" ALTER COLUMN "base_total" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "purchase_lines" ALTER COLUMN "vat_rate" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "purchase_orders" ALTER COLUMN "warehouse_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "purchase_orders" ALTER COLUMN "currency" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "purchase_orders" ALTER COLUMN "rate" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "purchase_orders" ALTER COLUMN "net" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "purchase_orders" ALTER COLUMN "vat" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "purchase_orders" ALTER COLUMN "expected_on" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "sales_lines" ALTER COLUMN "vat_rate" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "sales_orders" ALTER COLUMN "warehouse_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "sales_orders" ALTER COLUMN "currency" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "sales_orders" ALTER COLUMN "rate" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "sales_orders" ALTER COLUMN "net" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "sales_orders" ALTER COLUMN "vat" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "stock_moves" ALTER COLUMN "lot_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "stock_moves" ALTER COLUMN "warehouse_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "work_orders" ALTER COLUMN "warehouse_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "work_orders" ALTER COLUMN "due_on" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_order_id_sales_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."sales_orders"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "delivery_lines" ADD CONSTRAINT "delivery_lines_delivery_id_deliveries_id_fk" FOREIGN KEY ("delivery_id") REFERENCES "public"."deliveries"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "delivery_lines" ADD CONSTRAINT "delivery_lines_sales_line_id_sales_lines_id_fk" FOREIGN KEY ("sales_line_id") REFERENCES "public"."sales_lines"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "goods_returns" ADD CONSTRAINT "goods_returns_delivery_line_id_delivery_lines_id_fk" FOREIGN KEY ("delivery_line_id") REFERENCES "public"."delivery_lines"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "goods_returns" ADD CONSTRAINT "goods_returns_receipt_line_id_receipt_lines_id_fk" FOREIGN KEY ("receipt_line_id") REFERENCES "public"."receipt_lines"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "lots" ADD CONSTRAINT "lots_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "receipt_lines" ADD CONSTRAINT "receipt_lines_receipt_id_receipts_id_fk" FOREIGN KEY ("receipt_id") REFERENCES "public"."receipts"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "receipt_lines" ADD CONSTRAINT "receipt_lines_purchase_line_id_purchase_lines_id_fk" FOREIGN KEY ("purchase_line_id") REFERENCES "public"."purchase_lines"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "receipt_lines" ADD CONSTRAINT "receipt_lines_lot_id_lots_id_fk" FOREIGN KEY ("lot_id") REFERENCES "public"."lots"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_order_id_purchase_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."purchase_orders"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "stock_levels" ADD CONSTRAINT "stock_levels_lot_id_lots_id_fk" FOREIGN KEY ("lot_id") REFERENCES "public"."lots"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "stock_levels" ADD CONSTRAINT "stock_levels_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "deliveries_order_id_index" ON "deliveries" USING btree ("order_id");
--> statement-breakpoint
CREATE INDEX "delivery_lines_delivery_id_index" ON "delivery_lines" USING btree ("delivery_id");
--> statement-breakpoint
CREATE INDEX "lots_item_id_index" ON "lots" USING btree ("item_id");
--> statement-breakpoint
CREATE INDEX "lots_doc_no_index" ON "lots" USING btree ("doc_no");
--> statement-breakpoint
CREATE INDEX "receipt_lines_receipt_id_index" ON "receipt_lines" USING btree ("receipt_id");
--> statement-breakpoint
CREATE INDEX "receipts_order_id_index" ON "receipts" USING btree ("order_id");
--> statement-breakpoint
CREATE INDEX "stock_levels_warehouse_id_index" ON "stock_levels" USING btree ("warehouse_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "one_factory" ON "warehouses" USING btree ("is_factory") WHERE "warehouses"."is_factory";
--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_delivery_id_deliveries_id_fk" FOREIGN KEY ("delivery_id") REFERENCES "public"."deliveries"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_receipt_id_receipts_id_fk" FOREIGN KEY ("receipt_id") REFERENCES "public"."receipts"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_currency_currencies_code_fk" FOREIGN KEY ("currency") REFERENCES "public"."currencies"("code") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "parties" ADD CONSTRAINT "parties_currency_currencies_code_fk" FOREIGN KEY ("currency") REFERENCES "public"."currencies"("code") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_currency_currencies_code_fk" FOREIGN KEY ("currency") REFERENCES "public"."currencies"("code") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_currency_currencies_code_fk" FOREIGN KEY ("currency") REFERENCES "public"."currencies"("code") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "stock_moves" ADD CONSTRAINT "stock_moves_lot_id_lots_id_fk" FOREIGN KEY ("lot_id") REFERENCES "public"."lots"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "stock_moves" ADD CONSTRAINT "stock_moves_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "invoices_sales_order_id_index" ON "invoices" USING btree ("sales_order_id");
--> statement-breakpoint
CREATE INDEX "invoices_purchase_order_id_index" ON "invoices" USING btree ("purchase_order_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "one_invoice_per_delivery" ON "invoices" USING btree ("delivery_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "one_bill_per_receipt" ON "invoices" USING btree ("receipt_id");
--> statement-breakpoint
CREATE INDEX "stock_moves_lot_id_index" ON "stock_moves" USING btree ("lot_id");
--> statement-breakpoint
CREATE INDEX "stock_moves_doc_no_index" ON "stock_moves" USING btree ("doc_no");
--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "never_oversettled" CHECK ("invoices"."paid" >= 0 and "invoices"."credited" >= 0 and "invoices"."paid" + "invoices"."credited" <= "invoices"."total");
--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "total_is_net_plus_vat" CHECK ("invoices"."total" = "invoices"."net" + "invoices"."vat");
--> statement-breakpoint
ALTER TABLE "purchase_lines" ADD CONSTRAINT "not_over_received" CHECK ("purchase_lines"."received" between 0 and "purchase_lines"."qty");
--> statement-breakpoint
ALTER TABLE "sales_lines" ADD CONSTRAINT "not_over_delivered" CHECK ("sales_lines"."delivered" between 0 and "sales_lines"."qty");
