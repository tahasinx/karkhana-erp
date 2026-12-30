import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { Shell, type NavLink } from "@/components/shell";
import { isoDate } from "@/lib/format";
import { k } from "@/lib/i18n";
import { getI18n } from "@/lib/i18n/server";
import { can, type Permission } from "@/lib/permissions";
import { currentUser } from "@/lib/session";
import { waiting } from "@/services/queries";

export const dynamic = "force-dynamic";
const JOB: Record<string, string> = { admin: k("Administrator"), sales: k("Sales"), purchasing: k("Purchasing"), production: k("Production"), accounts: k("Accounts"), hr: k("HR") };

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await currentUser();
  const { t } = await getI18n();
  const w = await waiting(isoDate(new Date()));
  const show = (p: Permission, link: NavLink) => (can(user, p) ? [link] : []);
  const mine = (p: Permission, n: number) => (can(user, p) ? n : 0);
  const groups = [
    { title: t("Overview"), links: [{ href: "/dashboard", label: t("Dashboard"), icon: "home" }] },
    { title: t("Operations"), links: [
      { href: "/sales", label: t("Sales"), icon: "sales", count: mine("sales.write", w.drafts) },
      { href: "/production", label: t("Production"), icon: "work", count: mine("production.write", w.toStart) },
      { href: "/purchasing", label: t("Purchasing"), icon: "purchase", count: mine("purchasing.approve", w.approvals) },
      { href: "/stock", label: t("Stock"), icon: "stock" }] },
    { title: t("Business"), links: [
      { href: "/contacts", label: t("Contacts"), icon: "contact" },
      ...show("money.read", { href: "/money", label: t("Money"), icon: "money", count: mine("money.write", w.overdue) }),
      ...show("people.read", { href: "/people", label: t("People"), icon: "people", count: mine("people.write", w.leave) }),
      ...show("activity.read", { href: "/activity", label: t("Activity"), icon: "history" }),
      ...show("team.write", { href: "/team", label: t("Users"), icon: "team" })] },
  ] satisfies { title: string; links: NavLink[] }[];
  const create = [
    ...show("sales.write", { href: "/sales/new", label: t("Sales order"), icon: "sales" }),
    ...show("purchasing.write", { href: "/purchasing/new", label: t("Purchase order"), icon: "purchase" }),
    ...show("items.write", { href: "/stock/new", label: t("Item"), icon: "stock" }),
    ...(can(user, "customers.write") || can(user, "suppliers.write") ? [{ href: "/contacts/new", label: t("Contact"), icon: "contact" as const }] : []),
  ];
  return (
    <Shell groups={groups.filter((g) => g.links.length)} create={create} user={{ name: user.name, job: t(JOB[user.role]!) }} slim={(await cookies()).get("slim")?.value === "true"}>
      {children}
    </Shell>
  );
}
