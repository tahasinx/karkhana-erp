const DAY = 86_400_000;
const utc = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

export function monthBounds(month: string) {
  const [y = 0, m = 0] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { first: `${month}-01`, last: `${month}-${String(last).padStart(2, "0")}`, days: last };
}

/** Days of [from, to] inside the month, counting each date once even if requests overlap. */
export function daysInMonth(ranges: { from: string; to: string }[], month: string) {
  const { first, last } = monthBounds(month);
  const days = new Set<number>();
  for (const r of ranges) {
    for (let t = Math.max(utc(r.from), utc(first)); t <= Math.min(utc(r.to), utc(last)); t += DAY) days.add(t);
  }
  return days.size;
}

export function payFor(salary: number, unpaidDays: number, daysInThisMonth: number) {
  const deduction = Math.min(salary, Math.round((salary * unpaidDays) / daysInThisMonth));
  return { gross: salary, deduction, net: salary - deduction };
}
