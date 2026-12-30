import { saveEmployee } from "@/app/actions";
import type { employees } from "@/db";
import { getI18n } from "@/lib/i18n/server";
import { ActionForm } from "./forms";

export async function EmployeeForm({ employee, departments, today }: { employee?: typeof employees.$inferSelect; departments: string[]; today: string }) {
  const { t } = await getI18n();
  return (
    <ActionForm action={saveEmployee} label={t(employee ? "Save changes" : "Add employee")} className="form-grid" keep>
      {employee && <input type="hidden" name="id" value={employee.id} />}
      <label className="field"><span>{t("Name")}</span><input name="name" required maxLength={80} defaultValue={employee?.name} /></label>
      <label className="field"><span>{t("Job title")}</span><input name="title" required maxLength={80} defaultValue={employee?.title} /></label>
      <label className="field"><span>{t("Department")}</span><input name="department" required maxLength={80} list="departments" defaultValue={employee?.department} /></label>
      <datalist id="departments">{departments.map((d) => <option key={d} value={d} />)}</datalist>
      <label className="field"><span>{t("Monthly salary, ৳")}</span><input name="salary" inputMode="decimal" required defaultValue={employee && employee.salary / 100} /></label>
      <label className="field"><span>{t("First working day")}</span><input type="date" name="joined" required defaultValue={employee?.joinedOn ?? today} /></label>
      {employee && <label className="field"><span>{t("Last working day")}</span><input type="date" name="left" defaultValue={employee.leftOn ?? ""} /></label>}
    </ActionForm>
  );
}
