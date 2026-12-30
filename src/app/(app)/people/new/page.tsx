import { asc } from "drizzle-orm";
import { EmployeeForm } from "@/components/employee-form";
import { Crumbs, Head } from "@/components/ui";
import { employees, getDb } from "@/db";
import { isoDate } from "@/lib/format";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { allow } from "@/lib/session";

export const generateMetadata = pageTitle("New employee");

export default async function NewEmployee() {
  await allow("people.write");
  const { t } = await getI18n();
  const known = await getDb().selectDistinct({ d: employees.department }).from(employees).orderBy(asc(employees.department));
  return (
    <>
      <Crumbs href="/people" label={t("People")} here={t("New")} />
      <Head title={t("New employee")}>{t("They join the payroll from their first working day.")}</Head>
      <section><EmployeeForm departments={known.map((x) => x.d)} today={isoDate(new Date())} /></section>
    </>
  );
}
