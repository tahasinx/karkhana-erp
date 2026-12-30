import { desc, eq } from "drizzle-orm";
import { Head } from "@/components/ui";
import { auditLog, getDb, users } from "@/db";
import { showTime } from "@/lib/format";
import { allow } from "@/lib/session";

export const metadata = { title: "Activity" };
export default async function Activity() {
  await allow("activity.read");
  const rows = await getDb().select({ a: auditLog, name: users.name }).from(auditLog).innerJoin(users, eq(users.id, auditLog.userId)).orderBy(desc(auditLog.id)).limit(150);
  return (
    <>
      <Head title="Activity">Everything anyone has done, newest first. This record cannot be edited or deleted.</Head>
      <section><div className="scroll framed"><table><thead><tr><th>When</th><th>Who</th><th>What</th><th>Document</th></tr></thead>
        <tbody>{rows.map(({ a, name }) => <tr key={a.id}><td className="date">{showTime(a.createdAt)}</td><td>{name}</td><td>{a.action}</td><td>{a.docNo}</td></tr>)}</tbody></table></div></section>
    </>
  );
}
