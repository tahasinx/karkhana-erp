import Link from "next/link";
import type { ReactNode } from "react";
import { logout } from "@/app/actions";
import { Nav } from "@/components/nav";
import { can } from "@/lib/permissions";
import { currentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function Shell({ children }: { children: ReactNode }) {
  const user = await currentUser();
  const links = [
    { href: "/", label: "Today", kind: "none" }, { href: "/sales", label: "Sales", kind: "sales" },
    { href: "/production", label: "Production", kind: "work" }, { href: "/purchasing", label: "Purchasing", kind: "purchase" },
    { href: "/stock", label: "Stock", kind: "stock" },
    ...(can(user, "money.read") ? [{ href: "/money", label: "Money", kind: "money" }] : []),
    ...(can(user, "people.read") ? [{ href: "/people", label: "People", kind: "people" }] : []),
    ...(can(user, "activity.read") ? [{ href: "/activity", label: "Activity", kind: "none" }] : []),
  ];
  return (
    <div className="shell">
      <a className="skip" href="#main">Skip to content</a>
      <nav className="nav" aria-label="Main">
        <Link className="brand" href="/">Karkhana</Link><p>Shapla Cycle Works</p>
        <Nav links={links} />
        <div className="me"><strong>{user.name}</strong><span>Signed in as {user.role}</span><form action={logout}><button className="link">Sign out</button></form></div>
      </nav>
      <main className="main" id="main">{children}</main>
    </div>
  );
}
