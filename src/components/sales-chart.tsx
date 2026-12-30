import { showDate, taka } from "@/lib/format";
import type { Week } from "@/services/queries";

/** Round numbers in lakh for the axis, so labels stay short. */
function scale(max: number) {
  const unit = 10 ** Math.floor(Math.log10(Math.max(max, 1)));
  const step = [0.25, 0.5, 1, 2, 2.5].map((m) => m * unit).find((s) => max / s <= 4) ?? unit * 2.5;
  const ticks = Math.max(1, Math.ceil(max / step));
  return { top: step * ticks, ticks, step };
}
const short = (paisa: number) => (paisa === 0 ? "0" : paisa >= 1e7 ? `৳${paisa / 1e7}L` : `৳${Math.round(paisa / 1e5)}k`);
const day = (iso: string) => showDate(iso).replace(/ \d{4}$/, "");

/** Each bar is one week of sales, split into what the goods cost and what was left as gross profit. */
export function SalesChart({ weeks }: { weeks: Week[] }) {
  const { top, ticks, step } = scale(Math.max(...weeks.map((w) => w.sales)));
  return (
    <section>
      <div className="card-top"><div><h2>Weekly sales</h2><p>Last {weeks.length} weeks. L means lakh, 1,00,000 taka.</p></div>
        <div className="legend"><span><i style={{ background: "var(--c2)" }} />Gross profit</span><span><i style={{ background: "var(--c1)" }} />Cost of goods</span></div></div>
      <div className="chart">
        <div className="axis" aria-hidden>{Array.from({ length: ticks + 1 }, (_, i) => <span key={i}>{short(step * i)}</span>)}</div>
        <div className="bars" style={{ "--ticks": ticks } as React.CSSProperties}>
          {weeks.map((w) => (
            <button type="button" className="bar" key={w.start} aria-label={`Week of ${day(w.start)}: sales ${taka(w.sales)}, cost ${taka(w.cost)}, gross profit ${taka(w.sales - w.cost)}`}>
              {w.sales > 0 && <><i style={{ height: `${(100 * Math.max(0, w.sales - w.cost)) / top}%` }} /><i style={{ height: `${(100 * w.cost) / top}%` }} /></>}
              <span className="tip" aria-hidden><b>Week of {day(w.start)}</b><span>Sales</span><span>{taka(w.sales)}</span><span>Cost of goods</span><span>{taka(w.cost)}</span><span>Gross profit</span><span>{taka(w.sales - w.cost)}</span></span>
            </button>
          ))}
        </div>
        <div className="weeks" aria-hidden>{weeks.map((w) => <span key={w.start}>{day(w.start)}</span>)}</div>
      </div>
    </section>
  );
}
