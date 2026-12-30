import { asc, desc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { EmployeeForm } from "@/components/employee-form";
import { Crumbs, DocTitle, Empty, History, Slip } from "@/components/ui";
import { employees, getDb, payrollLines, payrollRuns } from "@/db";
import { isoDate } from "@/lib/format";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { toId } from "@/lib/params";
import { can } from "@/lib/permissions";
import { allow } from "@/lib/session";

export const generateMetadata = pageTitle("Employee");

export default async function Employee({ params }: { params: Promise<{ id: string }> }) {
  const user = await allow("people.read");
  const { t, n, cash, date, month } = await getI18n();
  const id = toId((await params).id);
  const db = getDb();
  const [e] = await db.select().from(employees).where(eq(employees.id, id));
  if (!e) notFound();
  const [pay, known] = await Promise.all([
    db.select({ l: payrollLines, r: payrollRuns }).from(payrollLines).innerJoin(payrollRuns, eq(payrollRuns.id, payrollLines.runId)).where(eq(payrollLines.employeeId, id)).orderBy(desc(payrollRuns.month)).limit(12),
    db.selectDistinct({ d: employees.department }).from(employees).orderBy(asc(employees.department)),
  ]);
  return (
    <>
      <Crumbs href="/people" label={t("People")} here={e.name} />
      <div className="cols">
        <div>
          <article className="sheet">
            <div className="sheet-top"><DocTitle kind="people" type={t(e.title)} no={e.name} /></div>
            <dl className="facts" style={{ marginBottom: 0 }}>
              <div><dt>{t("Department")}</dt><dd>{t(e.department)}</dd></div><div><dt>{t("Monthly salary")}</dt><dd>{cash(e.salary)}</dd></div><div><dt>{t("First working day")}</dt><dd>{date(e.joinedOn)}</dd></div>
              {e.leftOn && <div><dt>{t("Last working day")}</dt><dd>{date(e.leftOn)}</dd></div>}
            </dl>
          </article>
          {can(user, "people.write") && <section><h2>{t("Edit details")}</h2><EmployeeForm employee={e} departments={known.map((x) => x.d)} today={isoDate(new Date())} /></section>}
          <section><h2>{t("Payroll")}</h2>
            {pay.length === 0 ? <Empty>{t("Not on any payroll yet.")}</Empty> : <div className="scroll framed"><table><thead><tr><th>{t("Number")}</th><th>{t("Month")}</th><th className="num">{t("Unpaid days")}</th><th className="num">{t("Paid")}</th></tr></thead>
              <tbody>{pay.map(({ l, r }) => <tr key={r.id}><td><Slip kind="people" no={r.no} href={`/people/payroll/${r.id}`} /></td><td className="date">{month(r.month)}</td><td className="num">{n(l.unpaidDays)}</td><td className="num">{cash(l.net)}</td></tr>)}</tbody></table></div>}
          </section>
        </div>
        <div className="side"><History docNo={`EMPLOYEE-${id}`} /></div>
      </div>
    </>
  );
}
