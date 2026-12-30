import { asc, desc } from "drizzle-orm";
import { addUser, changeUser } from "@/app/actions";
import { ActionForm, StepButton } from "@/components/forms";
import { Head, Status } from "@/components/ui";
import { getDb, users } from "@/db";
import { k } from "@/lib/i18n";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { allow } from "@/lib/session";

export const generateMetadata = pageTitle("Users");
const ROLES: [string, string][] = [["admin", k("Administrator")], ["sales", k("Sales")], ["purchasing", k("Purchasing")], ["production", k("Production")], ["accounts", k("Accounts")], ["hr", k("HR")]];

export default async function Team() {
  const me = await allow("team.write");
  const { t } = await getI18n();
  const rows = await getDb().select({ id: users.id, name: users.name, email: users.email, role: users.role, active: users.active }).from(users).orderBy(desc(users.active), asc(users.name));
  const options = ROLES.map(([value, name]) => <option key={value} value={value}>{t(name)}</option>);
  return (
    <>
      <Head title={t("Users")}>{t("A role decides what someone sees and what they may do.")}</Head>
      <div className="cols">
        <section>
          {rows.map((u) => (
            <div className="trip" key={u.id}>
              <div className="trip-top"><div><strong>{u.name}</strong><br /><span className="muted">{u.email}</span></div><span>{t(ROLES.find(([r]) => r === u.role)![1])}</span><Status value={u.active ? "active" : "archived"} as={u.active ? undefined : t("No access")} /></div>
              {u.id === me.id ? <p className="small muted">{t("This is you.")}</p> : (
                <details><summary>{t("Change")}</summary>
                  <ActionForm action={changeUser} label={t("Save changes")} className="row">
                    <input type="hidden" name="id" value={u.id} />
                    <label className="field"><span>{t("Role")}</span><select key={u.role} name="role" defaultValue={u.role}>{options}</select></label>
                    <label className="field"><span>{t("New password, if needed")}</span><input name="password" type="password" autoComplete="new-password" maxLength={200} /></label>
                  </ActionForm>
                  <div className="acts">{u.active ? <StepButton name="blockUser" id={u.id} label={t("Remove access")} quiet /> : <StepButton name="unblockUser" id={u.id} label={t("Give access")} quiet />}</div>
                </details>
              )}
            </div>
          ))}
        </section>
        <section><h2>{t("Add a user")}</h2>
          <ActionForm action={addUser} label={t("Add user")}>
            <label className="field"><span>{t("Name")}</span><input name="name" required maxLength={80} autoComplete="off" /></label>
            <label className="field"><span>{t("Email")}</span><input name="email" type="email" required maxLength={200} autoComplete="off" /></label>
            <label className="field"><span>{t("Role")}</span><select name="role" defaultValue="sales">{options}</select></label>
            <label className="field"><span>{t("First password")}</span><input name="password" type="password" required minLength={10} maxLength={200} autoComplete="new-password" /><small>{t("At least 10 characters. Ask them to change it after signing in.")}</small></label>
          </ActionForm>
        </section>
      </div>
    </>
  );
}
