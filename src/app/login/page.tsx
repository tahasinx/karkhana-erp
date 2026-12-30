import Link from "next/link";
import { redirect } from "next/navigation";
import { Mark } from "@/components/icons";
import { LoginForm } from "@/components/login-form";
import { DEMO_PASSWORD, DEMO_USERS } from "@/db/demo-accounts";
import { LanguageButton } from "@/components/i18n";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { findUser } from "@/lib/session";

export const generateMetadata = pageTitle("Sign in");
export const dynamic = "force-dynamic";

export default async function Login() {
  if (await findUser()) redirect("/dashboard");
  const { t, locale } = await getI18n();
  const demo = process.env.DEMO_MODE === "true";
  return (
    <main className="login">
      <div className="login-form">
        <div className="login-top"><Link className="brand" href="/"><Mark />{t("Karkhana")}</Link><LanguageButton /></div>
        <div>
          <h1>{t("Sign in")}</h1><p className="muted" style={{ margin: ".25rem 0 1.5rem" }}>{t("Use the account your administrator gave you.")}</p>
          <LoginForm demo={demo ? DEMO_USERS.map(({ email, job, role }) => ({ email, job, role })) : []} demoPassword={demo ? DEMO_PASSWORD : ""} />
        </div>
        <p className="small muted">{t("Five wrong passwords lock an account for 15 minutes.")}</p>
      </div>
      <div className="login-show">
        <div><h2>{t("Know what to make, buy and ship today.")}</h2><p>{t("Each person sees the work that is waiting for them, and nothing they should not.")}</p></div>
        <img src={`/shots/dashboard-${locale}-dark.png`} alt={t("The dashboard with weekly sales, open orders and tasks")} width={1360} height={860} />
      </div>
    </main>
  );
}
