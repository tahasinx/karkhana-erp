import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEMO_USERS } from "@/db/demo";
import { makeI18n, toLatin } from "@/lib/i18n";
import { bn } from "@/lib/i18n/bn";
import { UNITS } from "@/lib/units";
import { m } from "@/lib/i18n/message";

/** Finds the English sentences passed to anything that ends up on screen. */
function keysInSource() {
  const keys = new Set<string>();
  const calls = /\b(?:t|tn|m|k|pageTitle|RuleError|audit|post|issue|receive|run)\(|\b(?:note|name|uom): (?=")|raw\(|return (?=")|=> (?=")/g;
  const files = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f) && !/lib\/i18n\/(bn|index)\.ts$/.test(f));
  for (const file of files) {
    const text = readFileSync(`src/${file}`, "utf8");
    const demo = file === "db/demo.ts";
    for (const call of text.matchAll(calls)) {
      const isCall = call[0].endsWith("(");
      if (demo || (!isCall && !/(app\/actions|services\/)/.test(file))) continue;
      let end = call.index + call[0].length;
      if (isCall) {
        // Take only the call's own arguments: stop at its closing bracket and skip nested objects and calls.
        let round = 1, curly = 0, out = "";
        for (let quote = ""; round > 0 && end < text.length; end++) {
          const c = text[end]!;
          if (quote) { if (c === quote && text[end - 1] !== "\\") quote = ""; }
          else if (c === '"' || c === "`") quote = c;
          else if (c === "(") round++; else if (c === ")") round--; else if (c === "{") curly++; else if (c === "}") curly--;
          if (round === 1 && curly === 0) out += c;
        }
        for (const s of out.matchAll(/"((?:[^"\\]|\\.)*)"/g)) add(s[1]!);
      } else add(/^"((?:[^"\\]|\\.)*)"/.exec(text.slice(end))?.[1] ?? "");
    }
  }
  function add(s: string) {
    const sentence = /^([A-Z{1৳]|, )/.test(s) && /[a-z]|L$/.test(s);
    if (s === "VAT" || (sentence && !/^[A-Z0-9-]+$/.test(s)) || /^(of|below|left) /.test(s)) keys.add(s);
  }
  // Labels that live in the database, and the reply that hides whether an account exists.
  keys.add("Opening balances").add(/WRONG = "([^"]+)"/.exec(readFileSync("src/services/auth.ts", "utf8"))![1]!);
  const seed = readFileSync("src/db/demo.ts", "utf8");
  for (const s of seed.matchAll(/code: [\w."]+, name: "([^"]+)"/g)) keys.add(s[1]!);
  for (const s of seed.matchAll(/\["[^"]+", "([^"]+)", "([^"]+)", \d+\]/g)) { keys.add(s[1]!); keys.add(s[2]!); }
  for (const u of UNITS) keys.add(u);
  for (const u of DEMO_USERS) keys.add(u.job);
  return [...keys].sort();
}
const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((x) => x[1]).sort();

describe("Bangla", () => {
  const keys = keysInSource();
  if (process.env.LIST_KEYS) console.log(JSON.stringify(keys.filter((key) => !bn[key]), null, 0));
  it("translates every sentence in the app", () => {
    expect(keys.length).toBeGreaterThan(300);
    expect(keys.filter((key) => !bn[key])).toEqual([]);
  });
  it("has no leftovers and keeps every placeholder", () => {
    expect(Object.keys(bn).filter((key) => !keys.includes(key))).toEqual([]);
    expect(Object.entries(bn).filter(([en, text]) => holes(en).join() !== holes(text).join())).toEqual([]);
  });
  it("formats numbers, money and dates for the reader", () => {
    const b = makeI18n("bn"), e = makeI18n("en");
    expect(b.cash(12_345_600)).toBe("৳১,২৩,৪৫৬");
    expect(e.cash(123_456, "USD")).toBe("$1,234.56");
    expect(b.cash(-123_456, "EUR")).toBe("−€১,২৩৪.৫৬");
    expect(b.date("2026-12-30")).toMatch(/৩০.*২০২৬/);
    expect(b.t(m("Received {amount}", { amount: { cash: 50_000, currency: "BDT" } }))).toContain("৳৫০০");
    expect(toLatin("১২,৫০০.৭৫")).toBe("12,500.75");
  });
});
