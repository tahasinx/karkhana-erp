export const ZONE = "Asia/Dhaka";
const number = new Intl.NumberFormat("en-IN");
const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: ZONE });
const moment = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: ZONE });
const iso = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE });

/** Whole paisa to taka, with South Asian digit grouping: 12345600 becomes ৳1,23,456. */
export function taka(paisa: number) {
  const whole = Math.trunc(Math.abs(paisa) / 100);
  const rest = Math.abs(paisa) % 100;
  return `${paisa < 0 ? "−" : ""}৳${number.format(whole)}${rest ? `.${String(rest).padStart(2, "0")}` : ""}`;
}
export const count = (n: number) => number.format(n);
export const showDate = (d: Date | string) => day.format(typeof d === "string" ? new Date(`${d}T12:00:00+06:00`) : d);
export const showTime = (d: Date) => moment.format(d);
export const isoDate = (d: Date) => iso.format(d);
export const addDays = (d: Date, days: number) => new Date(d.getTime() + days * 86_400_000);

/** "1,250.50" to 125050, or null if it is not a valid positive amount. */
export function parseTaka(input: string) {
  const text = input.replace(/[,৳\s]/g, "");
  if (!/^\d{1,11}(\.\d{1,2})?$/.test(text)) return null;
  const [whole = "0", rest = ""] = text.split(".");
  return Number(whole) * 100 + Number(rest.padEnd(2, "0"));
}

const SIGNS: Record<string, string> = { BDT: "৳", USD: "$", EUR: "€", GBP: "£" };
const western = new Intl.NumberFormat("en-US");
export const sign = (currency: string) => SIGNS[currency] ?? `${currency} `;
/** Taka keep South Asian grouping. Foreign amounts use thousands and always show cents. */
export function cash(minor: number, currency = "BDT") {
  if (currency === "BDT") return taka(minor);
  const abs = Math.abs(minor);
  return `${minor < 0 ? "−" : ""}${sign(currency)}${western.format(Math.trunc(abs / 100))}.${String(abs % 100).padStart(2, "0")}`;
}
export const percent = (basisPoints: number) => `${basisPoints / 100}%`;
/** Calendar arithmetic on ISO dates, free of time zones. */
export const shiftDate = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
