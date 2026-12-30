import { asc, desc, eq } from "drizzle-orm";
import { Plus } from "lucide-react";
import { requestLeave, runPayroll } from "@/app/actions";
import { ActionForm, StepButton } from "@/components/forms";
import { Empty, Head, Slip, Status } from "@/components/ui";
import { employees, getDb, leaveRequests, payrollRuns } from "@/db";
import { isoDate, showDate, taka } from "@/lib/format";
import { can } from "@/lib/permissions";
import { allow } from "@/lib/session";

export const metadata = { title: "People" };
export default async function People() {
  const user = await allow("people.read");
  const write = can(user, "people.write");
  const db = getDb();
  const [staff, leave, runs] = await Promise.all([
    db.select().from(employees).orderBy(asc(employees.department), asc(employees.name)),
    db.select({ l: leaveRequests, name: employees.name }).from(leaveRequests).innerJoin(employees, eq(employees.id, leaveRequests.employeeId)).orderBy(desc(leaveRequests.id)).limit(20),
    db.select().from(payrollRuns).orderBy(desc(payrollRuns.month)).limit(12),
  ]);
  const today = isoDate(new Date());
  return (
    <>
      <Head title="People" />
      <div className="cols">
        <section><h2>{staff.length} employees</h2><div className="scroll"><table>
          <thead><tr><th>Name</th><th>Department</th><th className="num">Monthly salary</th></tr></thead>
          <tbody>{staff.map((e) => <tr key={e.id}><td>{e.name}<small>{e.title}</small></td><td>{e.department}</td><td className="num">{taka(e.salary)}</td></tr>)}</tbody>
        </table></div></section>
        <div>
          <section><h2>Leave</h2>
            {leave.length === 0 ? <Empty>No leave has been requested.</Empty> : <ul>{leave.map(({ l, name }) => (
              <li key={l.id} style={{ padding: ".75rem 0", borderBottom: "1px solid var(--line)" }}>
                <strong>{name}</strong>, {l.reason.toLowerCase()}<br />{showDate(l.fromDate)} to {showDate(l.toDate)}, {l.paid ? "paid" : "unpaid"}
                {l.status === "pending" && write ? <div className="acts" style={{ marginTop: ".5rem" }}><StepButton name="approveLeave" id={l.id} label="Approve" /><StepButton name="rejectLeave" id={l.id} label="Reject" quiet /></div> : <div><Status value={l.status} /></div>}
              </li>))}</ul>}
            {write && <details><summary><Plus size={16} aria-hidden />Request leave</summary>
              <ActionForm action={requestLeave} label="Add request">
                <label className="field"><span>Employee</span><select name="employee" required defaultValue=""><option value="" disabled>Choose</option>{staff.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
                <div className="row"><label className="field"><span>First day</span><input type="date" name="from" required defaultValue={today} /></label><label className="field"><span>Last day</span><input type="date" name="to" required defaultValue={today} /></label></div>
                <label className="field"><span>Reason</span><input name="reason" required maxLength={200} /></label>
                <label className="check"><input type="checkbox" name="paid" defaultChecked />Paid leave</label>
              </ActionForm>
            </details>}
          </section>
          <section><h2>Payroll</h2>
            <table><tbody>{runs.map((r) => <tr key={r.id}><td><Slip kind="people" no={r.no} href={`/people/payroll/${r.id}`} /></td><td className="date">{r.month}</td><td className="num">{taka(r.total)}</td><td className="num"><Status value={r.status} /></td></tr>)}</tbody></table>
            {write && <details><summary><Plus size={16} aria-hidden />Run payroll</summary><ActionForm action={runPayroll} label="Run payroll" className="row"><label className="field"><span>Month</span><input type="month" name="month" required defaultValue={today.slice(0, 7)} max={today.slice(0, 7)} /></label></ActionForm></details>}
          </section>
        </div>
      </div>
    </>
  );
}
