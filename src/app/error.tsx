"use client";
import { useI18n } from "@/components/i18n";

export default function ErrorPage({ reset }: { reset: () => void }) {
  const { t } = useI18n();
  return <main className="main"><h1>{t("This page could not load")}</h1><p style={{ margin: "1rem 0" }}>{t("Your data is safe. Check your connection, then load the page again.")}</p><button onClick={reset}>{t("Load again")}</button></main>;
}
