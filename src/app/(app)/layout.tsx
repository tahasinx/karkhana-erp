import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { Shell, type NavLink } from "@/components/shell";
import { isoDate } from "@/lib/format";
import { can, type Permission } from "@/lib/permissions";
import { currentUser } from "@/lib/session";
import { waiting } from "@/services/queries";

export const dynamic = "force-dynamic";
const JOB: Record<string, string> = { admin: "Administrator", sales: "Sales", purchasing: "Purchasing", production: "Production", accounts: "Accounts", hr: "HR" };

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await currentUser();
  const w = await waiting(isoDate(new Date()));
  const show = (p: Permission, link: NavLink) => (can(user, p) ? [link] : []);
  const mine = (p: Permission, n: number) => (can(user, p) ? n : 0);
  const groups = [
    { title: "Overview", links: [{ href: "/dashboard", label: "Dashboard", icon: "home" }] },
    { title: "Operations", links: [
      { href: "/sales", label: "Sales", icon: "sales", count: mine("sales.write", w.drafts) },
      { href: "/production", label: "Production", icon: "work", count: mine("production.write", w.toStart) },
      { href: "/purchasing", label: "Purchasing", icon: "purchase", count: mine("purchasing.approve", w.approvals) },
      { href: "/stock", label: "Stock", icon: "stock" }] },
    { title: "Business", links: [
      ...show("money.read", { href: "/money", label: "Money", icon: "money", count: mine("money.write", w.overdue) }),
      ...show("people.read", { href: "/people", label: "People", icon: "people", count: mine("people.write", w.leave) }),
      ...show("activity.read", { href: "/activity", label: "Activity", icon: "history" })] },
  ] satisfies { title: string; links: NavLink[] }[];
  const create = [
    ...show("sales.write", { href: "/sales/new", label: "Sales order", icon: "sales" }),
    ...show("purchasing.write", { href: "/purchasing/new", label: "Purchase order", icon: "purchase" }),
  ];
  return (
    <Shell groups={groups.filter((g) => g.links.length)} create={create} user={{ name: user.name, job: JOB[user.role]! }} slim={(await cookies()).get("slim")?.value === "true"}>
      {children}
    </Shell>
  );
}
