import { sql } from "drizzle-orm";
import { auditLog, counters, getDb, journalEntries, journalLines, type Tx } from "@/db";
import { RuleError } from "@/lib/errors";
import { asMessage, type Text } from "@/lib/i18n/message";
import { can, type Permission, type User } from "@/lib/permissions";

/** Everything a business operation needs: one transaction, who is acting, and when. */
export type Ctx = { tx: Tx; user: User; at: Date };

export function transact<T>(user: User, work: (ctx: Ctx) => Promise<T>, at = new Date()) {
  return getDb().transaction((tx) => work({ tx, user, at }));
}

export function require(ctx: Ctx, permission: Permission) {
  if (!can(ctx.user, permission)) throw new RuleError("Your role does not allow this. Ask an administrator for access.");
}

/** The counter row stays locked until commit, so numbers have no gaps and no duplicates. */
export async function nextNo({ tx }: Ctx, prefix: string) {
  const [row] = await tx.insert(counters).values({ prefix, last: 1001 })
    .onConflictDoUpdate({ target: counters.prefix, set: { last: sql`${counters.last} + 1` } })
    .returning();
  return `${prefix}-${row!.last}`;
}

export async function audit(ctx: Ctx, docNo: string, action: Text) {
  await ctx.tx.insert(auditLog).values({ userId: ctx.user.id, docNo, action: asMessage(action).key, params: asMessage(action).params, createdAt: ctx.at });
}

export const ACC = {
  cash: "1000", receivable: "1100", stock: "1200", wip: "1210",
  vatIn: "1300", payable: "2000", salariesPayable: "2100", vatOut: "2200", capital: "3000",
  sales: "4000", salesReturns: "4100", exchange: "4900", cogs: "5000", priceDifference: "5100", salaries: "5200", labourAbsorbed: "5210",
} as const;

type Line = { account: string; debit?: number; credit?: number };

export async function post(ctx: Ctx, docNo: string, memo: Text, lines: Line[]) {
  // Rounding and exchange lines can fall on either side, so a negative amount switches sides.
  const real = lines.map((l) => {
    const net = (l.debit ?? 0) - (l.credit ?? 0);
    return { account: l.account, debit: Math.max(0, net), credit: Math.max(0, -net) };
  }).filter((l) => l.debit || l.credit);
  if (real.length === 0) return;
  const no = await nextNo(ctx, "JE");
  const [entry] = await ctx.tx.insert(journalEntries)
    .values({ no, memo: asMessage(memo).key, memoParams: asMessage(memo).params, docNo, userId: ctx.user.id, postedAt: ctx.at }).returning();
  await ctx.tx.insert(journalLines).values(real.map((l) => ({
    entryId: entry!.id, accountCode: l.account, debit: l.debit, credit: l.credit,
  })));
}
