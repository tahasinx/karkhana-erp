import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Karkhana", template: "%s | Karkhana" },
  description: "One system for a manufacturing business: sales, production, purchasing, stock, accounts and people.",
};
export default function Root({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
