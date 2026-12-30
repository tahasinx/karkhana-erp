import { addDays, count, isoDate, sign, taka, ZONE } from "../format";
import { bn } from "./bn";
import { asMessage, type Params, type Text, type Value } from "./message";

export const LOCALES = ["en", "bn"] as const;
export type Locale = (typeof LOCALES)[number];
export const isLocale = (v: unknown): v is Locale => LOCALES.includes(v as Locale);
export const LANGUAGE_NAME: Record<Locale, string> = { en: "English", bn: "বাংলা" };

/** Marks English text for translation where it is only stored for later, such as in a table of labels. */
export const k = (text: string) => text;

const BANGLA = "০১২৩৪৫৬৭৮৯";
const toBangla = (text: string) => text.replace(/\d/g, (d) => BANGLA[Number(d)]!);
/** Lets people type numbers with either set of digits. */
export const toLatin = (text: string) => text.replace(/[০-৯]/g, (d) => String(BANGLA.indexOf(d)));

const western = new Intl.NumberFormat("en-US");
const tag: Record<Locale, string> = { en: "en-GB", bn: "bn-BD" };

/** Everything a screen needs to speak one language. Works the same on the server and in the browser. */
export function makeI18n(locale: Locale) {
  const digits = locale === "bn" ? toBangla : (s: string) => s;
  const dates = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(tag[locale], { timeZone: ZONE, ...options });
  const day = dates({ day: "numeric", month: "short", year: "numeric" });
  const dayMonth = dates({ day: "numeric", month: "short" });
  const moment = dates({ day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const monthYear = dates({ month: "long", year: "numeric" });
  const noon = (iso: string) => new Date(`${iso}T12:00:00+06:00`);

  const n = (value: number) => digits(count(value));
  const cash = (minor: number, currency = "BDT") => {
    if (currency === "BDT") return digits(taka(minor));
    const abs = Math.abs(minor);
    return digits(`${minor < 0 ? "−" : ""}${sign(currency)}${western.format(Math.trunc(abs / 100))}.${String(abs % 100).padStart(2, "0")}`);
  };
  const date = (d: Date | string) => day.format(typeof d === "string" ? noon(d) : d);
  const month = (ym: string) => monthYear.format(noon(`${ym}-15`));
  const show = (v: Value): string => {
    if (typeof v === "string") return v;
    if (typeof v === "number") return n(v);
    if ("cash" in v) return cash(v.cash, v.currency);
    if ("date" in v) return date(v.date);
    if ("month" in v) return month(v.month);
    return v.list.map((x) => t(x)).join("; ");
  };
  function t(text: Text, params: Params = {}): string {
    const message = asMessage(text);
    const values = { ...message.params, ...params };
    const words = (locale === "bn" && bn[message.key]) || message.key;
    return words.replace(/\{(\w+)\}/g, (whole, name: string) => (values[name] === undefined ? whole : show(values[name])));
  }
  return {
    locale, t, n, cash, date, month,
    /** Picks the singular or plural sentence. Both must contain {n}. */
    tn: (one: string, many: string, value: number, params: Params = {}) => t(value === 1 ? one : many, { n: value, ...params }),
    shortDate: (iso: string) => dayMonth.format(noon(iso)),
    time: (d: Date) => moment.format(d),
    percent: (basisPoints: number) => `${digits(String(basisPoints / 100))}%`,
    decimal: (value: number) => digits(String(value)),
    sign,
  };
}
export type I18n = ReturnType<typeof makeI18n>;
export { addDays, isoDate };
