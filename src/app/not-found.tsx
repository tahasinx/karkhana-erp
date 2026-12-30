import Link from "next/link";
import { getI18n } from "@/lib/i18n/server";

export default async function NotFound() {
  const { t } = await getI18n();
  return <main className="main"><h1>{t("This page does not exist")}</h1><p style={{ marginTop: "1rem" }}>{t("The link may be old or mistyped.")} <Link href="/dashboard">{t("Go to the dashboard")}</Link></p></main>;
}
