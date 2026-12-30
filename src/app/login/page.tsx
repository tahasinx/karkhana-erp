import { redirect } from "next/navigation";
import { LoginForm } from "@/components/login-form";
import { DEMO_PASSWORD, DEMO_USERS } from "@/db/demo";
import { findUser } from "@/lib/session";

export const metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

const PILE = [
  ["k-sales", "Sales order", "40 bicycles for Rajshahi"], ["k-work", "Work order", "Build 72 wheels"],
  ["k-purchase", "Purchase order", "Rims, hubs and spokes"], ["k-money", "Invoice", "Paid, and in the books"],
];
export default async function Login() {
  if (await findUser()) redirect("/");
  const demo = process.env.DEMO_MODE === "true";
  return (
    <main className="login">
      <div><h1 style={{ marginBottom: "1.5rem" }}>Sign in to Karkhana</h1><LoginForm demo={demo ? DEMO_USERS.map(({ email, job }) => ({ email, job })) : []} demoPassword={demo ? DEMO_PASSWORD : ""} /></div>
      <div className="face">
        <div><h1>One order, followed all the way through the factory.</h1><p>Sales, production, purchasing, stock, accounts and people share the same papers, so nobody types anything twice.</p></div>
        <ul className="pile">{PILE.map(([k, a, b]) => <li key={k} className={k}><b>{a}</b><span>{b}</span></li>)}</ul>
      </div>
    </main>
  );
}
