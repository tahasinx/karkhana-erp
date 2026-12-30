import { m } from "@/lib/i18n/message";
import { desc, eq, sql } from "drizzle-orm";
import { currencies, getDb, invoices, parties, vatReturns, type Tx } from "@/db";
import { RuleError } from "@/lib/errors";
import { isoDate } from "@/lib/format";
import { toBase } from "@/lib/money";
import { monthBounds } from "@/lib/payroll";
import { ACC, audit, nextNo, post, require, type Ctx } from "./context";

type Db = Tx | ReturnType<typeof getDb>;
export type Invoice = typeof invoices.$inferSelect;
export const openOn = (i: Pick<Invoice, "total" | "paid" | "credited">) => i.total - i.paid - i.credited;

export async function rateOf({ tx }: Pick<Ctx, "tx">, code: string) {
  const [row] = await tx.select().from(currencies).where(eq(currencies.code, code));
  if (!row) throw new RuleError(m("{code} is not set up as a currency.", { code }));
  return row.rate;
}

export async function setRate(ctx: Ctx, code: string, rate: number) {
  require(ctx, "money.write");
  if (code === "BDT") throw new RuleError("Taka is the base currency, so its rate is always 1.");
  const [row] = await ctx.tx.update(currencies).set({ rate }).where(eq(currencies.code, code)).returning();
  if (!row) throw new RuleError(m("{code} is not set up as a currency.", { code }));
  await audit(ctx, code, m("Set the rate of 1 {code} to {rate} taka", { code, rate: rate / 1e6 }));
}

/** Taka still booked for the part of an invoice being cleared. The last part clears whatever is left. */
const baseFor = (inv: Invoice, amount: number) =>
  amount === openOn(inv) ? inv.baseTotal - inv.baseSettled : Math.min(inv.baseTotal - inv.baseSettled, toBase(amount, inv.rate));

async function lockInvoice(ctx: Ctx, id: number) {
  const [inv] = await ctx.tx.select().from(invoices).where(eq(invoices.id, id)).for("update");
  if (!inv) throw new RuleError("That invoice no longer exists.");
  return inv;
}

/** Pays in the invoice's currency at today's rate. The difference from the booked rate is an exchange gain or loss. */
export async function payInvoice(ctx: Ctx, id: number, amount: number) {
  require(ctx, "money.write");
  const inv = await lockInvoice(ctx, id);
  const open = openOn(inv);
  if (amount <= 0) throw new RuleError("Enter an amount greater than zero.");
  if (amount > open) throw new RuleError(m("Only {amount} is still open on {invoice}.", { amount: { cash: open, currency: inv.currency }, invoice: inv.no }));
  const [party] = await ctx.tx.select().from(parties).where(eq(parties.id, inv.partyId));
  const moved = toBase(amount, await rateOf(ctx, inv.currency));
  const cleared = baseFor(inv, amount);
  await ctx.tx.update(invoices).set({ paid: inv.paid + amount, baseSettled: inv.baseSettled + cleared }).where(eq(invoices.id, id));
  await post(ctx, inv.no, inv.kind === "receivable" ? m("Payment from {name}", { name: party!.name }) : m("Payment to {name}", { name: party!.name }),
    inv.kind === "receivable"
      ? [{ account: ACC.cash, debit: moved }, { account: ACC.receivable, credit: cleared }, { account: ACC.exchange, credit: moved - cleared }]
      : [{ account: ACC.payable, debit: cleared }, { account: ACC.cash, credit: moved }, { account: ACC.exchange, debit: moved - cleared }]);
  await audit(ctx, inv.no, m(inv.kind === "receivable" ? "Received {amount}" : "Paid {amount}", { amount: { cash: amount, currency: inv.currency } }));
}

/**
 * Credits an invoice for returned goods. The credit first reduces what is open.
 * Anything already paid beyond that is refunded in cash at today's rate.
 */
export async function creditInvoice(ctx: Ctx, id: number, credit: number) {
  const inv = await lockInvoice(ctx, id);
  const applied = Math.min(credit, openOn(inv));
  const refund = credit - applied;
  const cleared = applied > 0 ? baseFor(inv, applied) : 0;
  await ctx.tx.update(invoices).set({ credited: inv.credited + credit, paid: inv.paid - refund, baseSettled: inv.baseSettled + cleared }).where(eq(invoices.id, id));
  return { inv, cleared, refund, refundBase: refund > 0 ? toBase(refund, await rateOf(ctx, inv.currency)) : 0 };
}

export type Balance = { code: string; name: string; type: "asset" | "liability" | "equity" | "income" | "expense"; debit: number; credit: number; net: number };

/** Net is signed so that a normal balance for the account type is positive. */
export async function balances(db: Db = getDb()): Promise<Balance[]> {
  const { rows } = await db.execute<Omit<Balance, "net">>(sql`
    select a.code, a.name, a.type, coalesce(sum(l.debit), 0) as debit, coalesce(sum(l.credit), 0) as credit
    from accounts a left join journal_lines l on l.account_code = a.code group by a.code order by a.code`);
  return rows.map((r) => ({ ...r, net: r.type === "asset" || r.type === "expense" ? r.debit - r.credit : r.credit - r.debit }));
}

/** Compares the general ledger with the documents it is supposed to describe. */
export async function reconcile(db: Db = getDb()) {
  const { rows } = await db.execute<Record<"stock" | "moves" | "wip" | "receivable" | "payable" | "units" | "shelved", number>>(sql`
    select (select coalesce(sum(stock_value), 0) from items) as stock,
      (select coalesce(sum(value), 0) from stock_moves) as moves,
      (select coalesce(sum(qty_on_hand), 0) from items) as units,
      (select coalesce(sum(qty), 0) from stock_levels) as shelved,
      (select coalesce(sum(material_cost), 0) from work_orders where status = 'released') as wip,
      (select coalesce(sum(base_total - base_settled), 0) from invoices where kind = 'receivable') as receivable,
      (select coalesce(sum(base_total - base_settled), 0) from invoices where kind = 'payable') as payable`);
  const real = rows[0]!;
  const all = await balances(db);
  const ledger = (code: string) => all.find((b) => b.code === code)?.net ?? 0;
  const sum = (key: "debit" | "credit") => all.reduce((s, b) => s + b[key], 0);
  return [
    { name: "Total debits equal total credits", ledger: sum("debit"), source: sum("credit") },
    { name: "Stock account equals the value of items on the shelf", ledger: ledger(ACC.stock), source: real.stock },
    { name: "Stock on the shelf equals the sum of all stock moves", ledger: real.stock, source: real.moves },
    { name: "Batches in every warehouse add up to the stock count", ledger: real.units, source: real.shelved, units: true },
    { name: "Work in progress equals materials in open jobs", ledger: ledger(ACC.wip), source: real.wip },
    { name: "Receivables equal unpaid customer invoices", ledger: ledger(ACC.receivable), source: real.receivable },
    { name: "Payables equal unpaid supplier bills", ledger: ledger(ACC.payable), source: real.payable },
  ].map((c) => ({ units: false, ...c, ok: c.ledger === c.source }));
}

/** VAT charged and VAT paid per month, leaving out the entries that settle earlier returns. */
export async function vatMonths(db: Db = getDb()) {
  const { rows } = await db.execute<{ month: string; output: number; input: number }>(sql`
    select to_char(e.posted_at at time zone 'Asia/Dhaka', 'YYYY-MM') as month,
      coalesce(sum(l.credit - l.debit) filter (where l.account_code = ${ACC.vatOut}), 0) as output,
      coalesce(sum(l.debit - l.credit) filter (where l.account_code = ${ACC.vatIn}), 0) as input
    from journal_lines l join journal_entries e on e.id = l.entry_id
    where l.account_code in (${ACC.vatOut}, ${ACC.vatIn}) and e.doc_no not like 'VAT-%' group by 1 order by 1 desc`);
  return rows;
}

/** Settles all VAT up to the end of a month. VAT paid beyond VAT charged stays on account for next time. */
export async function settleVat(ctx: Ctx, month: string) {
  require(ctx, "money.write");
  if (month >= isoDate(ctx.at).slice(0, 7)) throw new RuleError("A month can be settled once it has ended.");
  await ctx.tx.execute(sql`select pg_advisory_xact_lock(41002)`);
  const [last] = await ctx.tx.select().from(vatReturns).orderBy(desc(vatReturns.month)).limit(1);
  if (last && last.month >= month) throw new RuleError(m("VAT is already settled up to {month}.", { month: { month: last.month } }));
  const { rows } = await ctx.tx.execute<{ output: number; input: number }>(sql`
    select coalesce(sum(l.credit - l.debit) filter (where l.account_code = ${ACC.vatOut}), 0) as output,
      coalesce(sum(l.debit - l.credit) filter (where l.account_code = ${ACC.vatIn}), 0) as input
    from journal_lines l join journal_entries e on e.id = l.entry_id
    where (e.posted_at at time zone 'Asia/Dhaka')::date <= ${monthBounds(month).last}::date or e.doc_no like 'VAT-%'`);
  const { output, input } = rows[0]!;
  if (output <= 0) throw new RuleError("There is no VAT to settle for that month.");
  const used = Math.max(0, Math.min(input, output));
  const paid = output - used;
  const no = await nextNo(ctx, "VAT");
  await ctx.tx.insert(vatReturns).values({ no, month, output, input: used, paid, createdAt: ctx.at });
  await post(ctx, no, m("VAT settled up to {month}", { month: { month } }), [{ account: ACC.vatOut, debit: output }, { account: ACC.vatIn, credit: used }, { account: ACC.cash, credit: paid }]);
  await audit(ctx, no, m("Settled VAT up to {month}, paid {amount}", { month: { month }, amount: { cash: paid, currency: "BDT" } }));
  return no;
}
