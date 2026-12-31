import type { Viewport } from "next";
import type { ReactNode } from "react";
import Script from "next/script";
import { I18nProvider } from "@/components/i18n";
import { getI18n } from "@/lib/i18n/server";
import { themeScript } from "@/lib/theme-script";
import "./globals.css";

export async function generateMetadata() {
  const { t } = await getI18n();
  return {
    title: { default: t("Karkhana, ERP for manufacturers"), template: `%s | ${t("Karkhana")}` },
    description: t("One system for a manufacturing business: sales, production, purchasing, stock, accounts and people."),
  };
}
export const viewport: Viewport = { themeColor: [{ media: "(prefers-color-scheme: light)", color: "#ffffff" }, { media: "(prefers-color-scheme: dark)", color: "#101012" }] };

export default async function Root({ children }: { children: ReactNode }) {
  const { locale } = await getI18n();
  return <html lang={locale} suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head><body><I18nProvider locale={locale}>{children}</I18nProvider><script dangerouslySetInnerHTML={{ __html: 'window.__APP_NAME="karkhana-erp";' }} /><Script src="/js/ping.js" strategy="lazyOnload" /><Script src="/js/thedev.js" strategy="lazyOnload" /></body></html>;
}
