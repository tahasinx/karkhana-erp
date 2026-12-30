import Link from "next/link";
import { redirect } from "next/navigation";
import { Mark } from "@/components/icons";
import { LoginForm } from "@/components/login-form";
import { DEMO_PASSWORD, DEMO_USERS } from "@/db/demo";
import { findUser } from "@/lib/session";

export const metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function Login() {
  if (await findUser()) redirect("/dashboard");
  const demo = process.env.DEMO_MODE === "true";
  return (
    <main className="login">
      <div className="login-form">
        <Link className="brand" href="/"><Mark />Karkhana</Link>
        <div>
          <h1>Sign in</h1><p className="muted" style={{ margin: ".25rem 0 1.5rem" }}>Use the account your administrator gave you.</p>
          <LoginForm demo={demo ? DEMO_USERS.map(({ email, job, role }) => ({ email, job, role })) : []} demoPassword={demo ? DEMO_PASSWORD : ""} />
        </div>
        <p className="small muted">Five wrong passwords lock an account for 15 minutes.</p>
      </div>
      <div className="login-show">
        <div><h2>Know what to make, buy and ship today.</h2><p>Each person sees the work that is waiting for them, and nothing they should not.</p></div>
        <img src="/shots/dashboard-dark.png" alt="The dashboard with weekly sales, open orders and tasks" width={1360} height={860} />
      </div>
    </main>
  );
}
