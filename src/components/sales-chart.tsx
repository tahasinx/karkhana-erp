import { getI18n } from "@/lib/i18n/server";
import type { Week } from "@/services/queries";

/** Round numbers in lakh for the axis, so labels stay short. */
function scale(max: number) {
  const unit = 10 ** Math.floor(Math.log10(Math.max(max, 1)));
  const step = [0.25, 0.5, 1, 2, 2.5].map((m) => m * unit).find((s) => max / s <= 4) ?? unit * 2.5;
  const ticks = Math.max(1, Math.ceil(max / step));
  return { top: step * ticks, ticks, step };
}

/** Each bar is one week of sales, split into what the goods cost and what was left as gross profit. */
export async function SalesChart({ weeks }: { weeks: Week[] }) {
  const { t, n, cash, decimal, shortDate: day } = await getI18n();
  const short = (paisa: number) => (paisa === 0 ? n(0) : paisa >= 1e7 ? t("৳{n}L", { n: decimal(paisa / 1e7) }) : t("৳{n}k", { n: Math.round(paisa / 1e5) }));
  const { top, ticks, step } = scale(Math.max(...weeks.map((w) => w.sales)));
  return (
    <section>
      <div className="card-top"><div><h2>{t("Weekly sales")}</h2><p>{t("Last {n} weeks, before VAT. L means lakh, 1,00,000 taka.", { n: weeks.length })}</p></div>
        <div className="legend"><span><i style={{ background: "var(--c2)" }} />{t("Gross profit")}</span><span><i style={{ background: "var(--c1)" }} />{t("Cost of goods")}</span></div></div>
      <div className="chart">
        <div className="axis" aria-hidden>{Array.from({ length: ticks + 1 }, (_, i) => <span key={i}>{short(step * i)}</span>)}</div>
        <div className="bars" style={{ "--ticks": ticks } as React.CSSProperties}>
          {weeks.map((w) => (
            <button type="button" className="bar" key={w.start} aria-label={t("Week of {date}: sales {sales}, cost {cost}, gross profit {profit}", { date: day(w.start), sales: cash(w.sales), cost: cash(w.cost), profit: cash(w.sales - w.cost) })}>
              {w.sales > 0 && <><i style={{ height: `${(100 * Math.max(0, w.sales - w.cost)) / top}%` }} /><i style={{ height: `${(100 * w.cost) / top}%` }} /></>}
              <span className="tip" aria-hidden><b>{t("Week of {date}", { date: day(w.start) })}</b><span>{t("Sales")}</span><span>{cash(w.sales)}</span><span>{t("Cost of goods")}</span><span>{cash(w.cost)}</span><span>{t("Gross profit")}</span><span>{cash(w.sales - w.cost)}</span></span>
            </button>
          ))}
        </div>
        <div className="weeks" aria-hidden>{weeks.map((w) => <span key={w.start}>{day(w.start)}</span>)}</div>
      </div>
    </section>
  );
}
