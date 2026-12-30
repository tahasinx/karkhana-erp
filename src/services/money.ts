import { eq, sql } from "drizzle-orm";
import { getDb, invoices, parties, type Tx } from "@/db";
import { RuleError } from "@/lib/errors";
import { taka } from "@/lib/format";
import { ACC, audit, post, require, type Ctx } from "./context";

export async function payInvoice(ctx: Ctx, id: number, amount: number) {
  require(ctx, "money.write");
  const [inv] = await ctx.tx.select().from(invoices).where(eq(invoices.id, id)).for("update");
  if (!inv) throw new RuleError("That invoice no longer exists.");
  const open = inv.total - inv.paid;
  if (amount <= 0) throw new RuleError("Enter an amount greater than zero.");
  if (amount > open) throw new RuleError(`Only ${taka(open)} is still open on ${inv.no}.`);
  const [party] = await ctx.tx.select().from(parties).where(eq(parties.id, inv.partyId));
  await ctx.tx.update(invoices).set({ paid: inv.paid + amount }).where(eq(invoices.id, id));
  await post(ctx, inv.no, inv.kind === "receivable" ? `Payment from ${party!.name}` : `Payment to ${party!.name}`,
    inv.kind === "receivable"
      ? [{ account: ACC.cash, debit: amount }, { account: ACC.receivable, credit: amount }]
      : [{ account: ACC.payable, debit: amount }, { account: ACC.cash, credit: amount }]);
  await audit(ctx, inv.no, `${inv.kind === "receivable" ? "Received" : "Paid"} ${taka(amount)}`);
}

export type Balance = { code: string; name: string; type: "asset" | "liability" | "equity" | "income" | "expense"; debit: number; credit: number; net: number };

/** Net is signed so that a normal balance for the account type is positive. */
export async function balances(db: Tx | ReturnType<typeof getDb> = getDb()): Promise<Balance[]> {
  const { rows } = await db.execute<Omit<Balance, "net">>(sql`
    select a.code, a.name, a.type, coalesce(sum(l.debit), 0) as debit, coalesce(sum(l.credit), 0) as credit
    from accounts a left join journal_lines l on l.account_code = a.code group by a.code order by a.code`);
  return rows.map((r) => ({ ...r, net: r.type === "asset" || r.type === "expense" ? r.debit - r.credit : r.credit - r.debit }));
}

/** Compares the general ledger with the documents it is supposed to describe. */
export async function reconcile(db: Tx | ReturnType<typeof getDb> = getDb()) {
  const { rows } = await db.execute<Record<"stock" | "moves" | "wip" | "receivable" | "payable", number>>(sql`
    select (select coalesce(sum(stock_value), 0) from items) as stock,
      (select coalesce(sum(value), 0) from stock_moves) as moves,
      (select coalesce(sum(material_cost), 0) from work_orders where status = 'released') as wip,
      (select coalesce(sum(total - paid), 0) from invoices where kind = 'receivable') as receivable,
      (select coalesce(sum(total - paid), 0) from invoices where kind = 'payable') as payable`);
  const real = rows[0]!;
  const all = await balances(db);
  const ledger = (code: string) => all.find((b) => b.code === code)?.net ?? 0;
  const sum = (key: "debit" | "credit") => all.reduce((s, b) => s + b[key], 0);
  return [
    { name: "Total debits equal total credits", ledger: sum("debit"), source: sum("credit") },
    { name: "Stock account equals the value of items on the shelf", ledger: ledger(ACC.stock), source: real.stock },
    { name: "Stock on the shelf equals the sum of all stock moves", ledger: real.stock, source: real.moves },
    { name: "Work in progress equals materials in open jobs", ledger: ledger(ACC.wip), source: real.wip },
    { name: "Receivables equal unpaid customer invoices", ledger: ledger(ACC.receivable), source: real.receivable },
    { name: "Payables equal unpaid supplier bills", ledger: ledger(ACC.payable), source: real.payable },
  ].map((c) => ({ ...c, ok: c.ledger === c.source }));
}
