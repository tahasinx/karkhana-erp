import { asc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { StepButton } from "@/components/forms";
import { Crumbs, DocTitle, History, Status } from "@/components/ui";
import { employees, getDb, payrollLines, payrollRuns } from "@/db";
import { toId } from "@/lib/params";
import { can } from "@/lib/permissions";
import { getI18n } from "@/lib/i18n/server";
import { allow } from "@/lib/session";

export default async function Payroll({ params }: { params: Promise<{ id: string }> }) {
  const user = await allow("people.read");
  const { t, n, cash, month, date } = await getI18n();
  const id = toId((await params).id);
  const db = getDb();
  const [run] = await db.select().from(payrollRuns).where(eq(payrollRuns.id, id));
  if (!run) notFound();
  const lines = await db.select({ l: payrollLines, e: employees }).from(payrollLines).innerJoin(employees, eq(employees.id, payrollLines.employeeId)).where(eq(payrollLines.runId, id)).orderBy(asc(employees.name));
  return (
    <>
      <Crumbs href="/people" label={t("People")} here={run.no} />
      <div className="cols">
      <article className="sheet">
        <div className="sheet-top"><DocTitle kind="people" type={t("Payroll for {month}", { month: { month: run.month } })} no={run.no} /><Status value={run.status} /></div>
        <div className="scroll"><table>
          <thead><tr><th>{t("Employee")}</th><th className="num">{t("Salary")}</th><th className="num">{t("Unpaid days")}</th><th className="num">{t("Deduction")}</th><th className="num">{t("To pay")}</th></tr></thead>
          <tbody>{lines.map(({ l, e }) => <tr key={e.id}><td>{e.name}</td><td className="num">{cash(l.gross)}</td><td className="num">{l.unpaidDays ? n(l.unpaidDays) : ""}</td><td className="num">{l.deduction ? cash(l.deduction) : ""}</td><td className="num">{cash(l.net)}</td></tr>)}</tbody>
          <tfoot><tr><td colSpan={4}>{t("Total, run on {date}", { date: date(run.createdAt) })}</td><td className="num">{cash(run.total)}</td></tr></tfoot>
        </table></div>
        {run.status === "posted" && can(user, "payroll.pay") && <div className="acts"><StepButton name="payPayroll" id={id} label={t("Pay salaries")} /></div>}
      </article>
      <div className="side">
      <History docNo={run.no} />
      </div>
      </div>
    </>
  );
}
