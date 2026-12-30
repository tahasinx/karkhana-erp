import { asc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { StepButton } from "@/components/forms";
import { History, Status } from "@/components/ui";
import { employees, getDb, payrollLines, payrollRuns } from "@/db";
import { showDate, taka } from "@/lib/format";
import { can } from "@/lib/permissions";
import { allow } from "@/lib/session";
import { historyOf } from "@/services/queries";

export default async function Payroll({ params }: { params: Promise<{ id: string }> }) {
  const user = await allow("people.read");
  const id = Number((await params).id);
  const db = getDb();
  const [run] = Number.isSafeInteger(id) && id < 2 ** 31 ? await db.select().from(payrollRuns).where(eq(payrollRuns.id, id)) : [];
  if (!run) notFound();
  const lines = await db.select({ l: payrollLines, e: employees }).from(payrollLines).innerJoin(employees, eq(employees.id, payrollLines.employeeId)).where(eq(payrollLines.runId, id)).orderBy(asc(employees.name));
  return (
    <>
      <article className="sheet k-people">
        <div className="sheet-top"><div><p>Payroll for {run.month}</p><h1 className="docno">{run.no}</h1></div><Status value={run.status} /></div>
        <div className="scroll"><table>
          <thead><tr><th>Employee</th><th className="num">Salary</th><th className="num">Unpaid days</th><th className="num">Deduction</th><th className="num">To pay</th></tr></thead>
          <tbody>{lines.map(({ l, e }) => <tr key={e.id}><td>{e.name}</td><td className="num">{taka(l.gross)}</td><td className="num">{l.unpaidDays || ""}</td><td className="num">{l.deduction ? taka(l.deduction) : ""}</td><td className="num">{taka(l.net)}</td></tr>)}</tbody>
          <tfoot><tr><td colSpan={4}>Total, run on {showDate(run.createdAt)}</td><td className="num">{taka(run.total)}</td></tr></tfoot>
        </table></div>
        {run.status === "posted" && can(user, "payroll.pay") && <div className="acts"><StepButton name="payPayroll" id={id} label="Pay salaries" /></div>}
      </article>
      <History rows={await historyOf(run.no)} />
    </>
  );
}
