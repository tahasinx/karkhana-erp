import { sql } from "drizzle-orm";
import { auditLog, counters, getDb, journalEntries, journalLines, type Tx } from "@/db";
import { RuleError } from "@/lib/errors";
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

export async function audit(ctx: Ctx, docNo: string, action: string) {
  await ctx.tx.insert(auditLog).values({ userId: ctx.user.id, docNo, action, createdAt: ctx.at });
}

export const ACC = {
  cash: "1000", receivable: "1100", stock: "1200", wip: "1210",
  payable: "2000", salariesPayable: "2100", capital: "3000",
  sales: "4000", cogs: "5000", salaries: "5200", labourAbsorbed: "5210",
} as const;

type Line = { account: string; debit?: number; credit?: number };

export async function post(ctx: Ctx, docNo: string, memo: string, lines: Line[]) {
  const real = lines.filter((l) => l.debit || l.credit);
  if (real.length === 0) return;
  const no = await nextNo(ctx, "JE");
  const [entry] = await ctx.tx.insert(journalEntries)
    .values({ no, memo, docNo, userId: ctx.user.id, postedAt: ctx.at }).returning();
  await ctx.tx.insert(journalLines).values(real.map((l) => ({
    entryId: entry!.id, accountCode: l.account, debit: l.debit ?? 0, credit: l.credit ?? 0,
  })));
}
