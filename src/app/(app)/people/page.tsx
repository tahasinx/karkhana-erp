import { asc, desc, eq } from "drizzle-orm";
import { Plus } from "lucide-react";
import Link from "next/link";
import { requestLeave, runPayroll } from "@/app/actions";
import { ActionForm, StepButton } from "@/components/forms";
import { Empty, Head, Slip, Status } from "@/components/ui";
import { employees, getDb, leaveRequests, payrollRuns } from "@/db";
import { isoDate } from "@/lib/format";
import { can } from "@/lib/permissions";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { allow } from "@/lib/session";

export const generateMetadata = pageTitle("People");
export default async function People() {
  const user = await allow("people.read");
  const { t, tn, cash, month } = await getI18n();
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
      <Head title={t("People")} action={write && <Link className="btn" href="/people/new"><Plus size={16} aria-hidden />{t("New employee")}</Link>} />
      <div className="cols">
        <section><h2>{tn("{n} employee", "{n} employees", staff.filter((e) => !e.leftOn || e.leftOn >= today).length)}</h2><div className="scroll"><table>
          <thead><tr><th>{t("Name")}</th><th>{t("Department")}</th><th className="num">{t("Monthly salary")}</th></tr></thead>
          <tbody>{staff.map((e) => <tr key={e.id}><td><Link href={`/people/${e.id}`}>{e.name}</Link><small>{t(e.title)}{e.leftOn && `, ${t("left {date}", { date: { date: e.leftOn } })}`}</small></td><td>{t(e.department)}</td><td className="num">{cash(e.salary)}</td></tr>)}</tbody>
        </table></div></section>
        <div>
          <section><h2>{t("Leave")}</h2>
            {leave.length === 0 ? <Empty>{t("No leave has been requested.")}</Empty> : <ul>{leave.map(({ l, name }) => (
              <li key={l.id} style={{ padding: ".75rem 0", borderBottom: "1px solid var(--line)" }}>
                <strong>{name}</strong>, {l.reason}<br />{t(l.paid ? "{from} to {to}, paid" : "{from} to {to}, unpaid", { from: { date: l.fromDate }, to: { date: l.toDate } })}
                {l.status === "pending" && write ? <div className="acts" style={{ marginTop: ".5rem" }}><StepButton name="approveLeave" id={l.id} label={t("Approve")} /><StepButton name="rejectLeave" id={l.id} label={t("Reject")} quiet /></div> : <div><Status value={l.status} /></div>}
              </li>))}</ul>}
            {write && <details><summary><Plus size={16} aria-hidden />{t("Request leave")}</summary>
              <ActionForm action={requestLeave} label={t("Add request")}>
                <label className="field"><span>{t("Employee")}</span><select name="employee" required defaultValue=""><option value="" disabled>{t("Choose")}</option>{staff.filter((e) => !e.leftOn || e.leftOn >= today).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
                <div className="row"><label className="field"><span>{t("First day")}</span><input type="date" name="from" required defaultValue={today} /></label><label className="field"><span>{t("Last day")}</span><input type="date" name="to" required defaultValue={today} /></label></div>
                <label className="field"><span>{t("Reason")}</span><input name="reason" required maxLength={200} /></label>
                <label className="check"><input type="checkbox" name="paid" defaultChecked />{t("Paid leave")}</label>
              </ActionForm>
            </details>}
          </section>
          <section><h2>{t("Payroll")}</h2>
            <table><tbody>{runs.map((r) => <tr key={r.id}><td><Slip kind="people" no={r.no} href={`/people/payroll/${r.id}`} /></td><td className="date">{month(r.month)}</td><td className="num">{cash(r.total)}</td><td className="num"><Status value={r.status} /></td></tr>)}</tbody></table>
            {write && <details><summary><Plus size={16} aria-hidden />{t("Run payroll")}</summary><ActionForm action={runPayroll} label={t("Run payroll")} className="row"><label className="field"><span>{t("Month")}</span><input type="month" name="month" required defaultValue={today.slice(0, 7)} max={today.slice(0, 7)} /></label></ActionForm></details>}
          </section>
        </div>
      </div>
    </>
  );
}
