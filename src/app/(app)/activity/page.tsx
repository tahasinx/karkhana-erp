import { desc, eq } from "drizzle-orm";
import { Head } from "@/components/ui";
import { auditLog, getDb, users } from "@/db";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { allow } from "@/lib/session";

export const generateMetadata = pageTitle("Activity");
export default async function Activity() {
  await allow("activity.read");
  const { t, time } = await getI18n();
  const rows = await getDb().select({ a: auditLog, name: users.name }).from(auditLog).innerJoin(users, eq(users.id, auditLog.userId)).orderBy(desc(auditLog.id)).limit(150);
  return (
    <>
      <Head title={t("Activity")}>{t("Everything anyone has done, newest first. This record cannot be edited or deleted.")}</Head>
      <section><div className="scroll framed"><table><thead><tr><th>{t("When")}</th><th>{t("Who")}</th><th>{t("What")}</th><th>{t("Document")}</th></tr></thead>
        <tbody>{rows.map(({ a, name }) => <tr key={a.id}><td className="date">{time(a.createdAt)}</td><td>{name}</td><td>{t(a.action, a.params)}</td><td>{a.docNo}</td></tr>)}</tbody></table></div></section>
    </>
  );
}
