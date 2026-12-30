"use client";
import { Moon, Sun } from "lucide-react";
import { useI18n } from "./i18n";




export function ThemeButton() {
  const { t } = useI18n();
  return (
    <button type="button" className="quiet icon" aria-label={t("Switch between light and dark")} onClick={() => {
      const root = document.documentElement;
      const dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
      root.dataset.theme = dark ? "light" : "dark";
      try { localStorage.setItem("theme", root.dataset.theme); } catch { /* private mode: lasts for this page */ }
    }}><Sun size={16} className="in-dark" aria-hidden /><Moon size={16} className="in-light" aria-hidden /></button>
  );
}
