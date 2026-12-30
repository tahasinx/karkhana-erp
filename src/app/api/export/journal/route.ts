import { asc, eq } from "drizzle-orm";
import { accounts, getDb, journalEntries, journalLines } from "@/db";
import { isoDate } from "@/lib/format";
import { getI18n } from "@/lib/i18n/server";
import { can } from "@/lib/permissions";
import { findUser } from "@/lib/session";

/** Quotes every cell, and defuses text that a spreadsheet would run as a formula. */
const cell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replaceAll('"', '""')}"`;
const plain = (paisa: number) => (paisa / 100).toFixed(2);

export async function GET() {
  const user = await findUser();
  if (!user) return new Response("Sign in first.", { status: 401 });
  if (!can(user, "money.read")) return new Response("Your role does not allow this.", { status: 403 });
  const { t } = await getI18n();
  const rows = await getDb().select({ e: journalEntries, l: journalLines, account: accounts.name }).from(journalLines)
    .innerJoin(journalEntries, eq(journalEntries.id, journalLines.entryId)).innerJoin(accounts, eq(accounts.code, journalLines.accountCode)).orderBy(asc(journalLines.id));
  const csv = [["Date", "Entry", "Document", "Memo", "Code", "Account", "Debit", "Credit"],
    ...rows.map(({ e, l, account }) => [isoDate(e.postedAt), e.no, e.docNo, t(e.memo, e.memoParams), l.accountCode, t(account), plain(l.debit), plain(l.credit)])]
    .map((r) => r.map(cell).join(",")).join("\r\n");
  return new Response(`\uFEFF${csv}`, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="journal-${isoDate(new Date())}.csv"`, "Cache-Control": "no-store" } });
}
