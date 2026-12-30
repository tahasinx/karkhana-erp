import { m } from "@/lib/i18n/message";
import { and, eq, gte, isNull, lte, or } from "drizzle-orm";
import { employees, leaveRequests, payrollLines, payrollRuns } from "@/db";
import { RuleError } from "@/lib/errors";
import { isoDate, shiftDate } from "@/lib/format";
import { daysInMonth, monthBounds, payFor } from "@/lib/payroll";
import { ACC, audit, nextNo, post, require, type Ctx } from "./context";

export async function requestLeave(ctx: Ctx, input: { employeeId: number; fromDate: string; toDate: string; paid: boolean; reason: string }) {
  require(ctx, "people.write");
  if (input.toDate < input.fromDate) throw new RuleError("The last day cannot be before the first day.");
  await ctx.tx.insert(leaveRequests).values(input);
}

export async function decideLeave(ctx: Ctx, id: number, status: "approved" | "rejected") {
  require(ctx, "people.write");
  const [leave] = await ctx.tx.update(leaveRequests).set({ status })
    .where(and(eq(leaveRequests.id, id), eq(leaveRequests.status, "pending"))).returning();
  if (!leave) throw new RuleError("This request has already been decided.");
  await audit(ctx, `LEAVE-${id}`, status === "approved" ? "Approved leave" : "Rejected leave");
}

export async function runPayroll(ctx: Ctx, month: string) {
  require(ctx, "people.write");
  if (month > isoDate(ctx.at).slice(0, 7)) throw new RuleError("Payroll cannot be run for a future month.");
  const [done] = await ctx.tx.select().from(payrollRuns).where(eq(payrollRuns.month, month));
  if (done) throw new RuleError(m("Payroll for {month} has already been run as {no}.", { month: { month }, no: done.no }));
  const { last, days } = monthBounds(month);
  const staff = await ctx.tx.select().from(employees).where(and(lte(employees.joinedOn, last), or(isNull(employees.leftOn), gte(employees.leftOn, `${month}-01`))));
  if (!staff.length) throw new RuleError("Nobody was employed in that month.");
  const leave = await ctx.tx.select().from(leaveRequests).where(and(eq(leaveRequests.status, "approved"), eq(leaveRequests.paid, false)));
  const lines = staff.map((e) => {
    const unpaidDays = daysInMonth([
      ...leave.filter((l) => l.employeeId === e.id).map((l) => ({ from: l.fromDate, to: l.toDate })),
      // Days before a mid-month start are not paid.
      ...(e.joinedOn > `${month}-01` ? [{ from: `${month}-01`, to: shiftDate(e.joinedOn, -1) }] : []),
      // Nor are days after the last working day.
      ...(e.leftOn && e.leftOn < last ? [{ from: shiftDate(e.leftOn, 1), to: last }] : []),
    ], month);
    return { employeeId: e.id, unpaidDays, ...payFor(e.salary, unpaidDays, days) };
  });
  const net = lines.reduce((s, l) => s + l.net, 0);
  const no = await nextNo(ctx, "PAY");
  const [run] = await ctx.tx.insert(payrollRuns).values({ no, month, total: net, createdAt: ctx.at }).returning();
  await ctx.tx.insert(payrollLines).values(lines.map((l) => ({ ...l, runId: run!.id })));
  await post(ctx, no, m("Salaries for {month}", { month: { month } }), [{ account: ACC.salaries, debit: net }, { account: ACC.salariesPayable, credit: net }]);
  await audit(ctx, no, m("Ran payroll for {month}", { month: { month } }));
  return run!;
}

export async function payPayroll(ctx: Ctx, id: number) {
  require(ctx, "payroll.pay");
  const [run] = await ctx.tx.update(payrollRuns).set({ status: "paid" })
    .where(and(eq(payrollRuns.id, id), eq(payrollRuns.status, "posted"))).returning();
  if (!run) throw new RuleError("This payroll has already been paid.");
  await post(ctx, run.no, m("Salaries paid for {month}", { month: { month: run.month } }), [
    { account: ACC.salariesPayable, debit: run.total }, { account: ACC.cash, credit: run.total },
  ]);
  await audit(ctx, run.no, "Paid salaries");
}
