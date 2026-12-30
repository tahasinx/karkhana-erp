import { asc, eq, lt } from "drizzle-orm";
import { Banknote, Boxes, ChevronRight, ClipboardList, Factory, PackageCheck, TrendingDown, TrendingUp, TriangleAlert, Wallet, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { Tile, type Kind } from "@/components/icons";
import { SalesChart } from "@/components/sales-chart";
import { Empty, Head, Slip, Status } from "@/components/ui";
import { getDb, items, parties, salesOrders } from "@/db";
import { addDays, count, isoDate, showDate, showTime, taka } from "@/lib/format";
import { can } from "@/lib/permissions";
import { currentUser } from "@/lib/session";
import { balances } from "@/services/money";
import { latestActivity, readiness, salesBetween, waiting, weeklySales } from "@/services/queries";

export const metadata = { title: "Dashboard" };

function Kpi({ icon: Icon, label, value, note, change }: { icon: LucideIcon; label: string; value: string; note: string; change?: number | null }) {
  return (
    <div className="kpi"><span className="tile"><Icon size={16} aria-hidden /></span><p>{label}</p>
      <strong>{value}{change != null && <span className={`state ${change >= 0 ? "good" : "bad"}`}>{change >= 0 ? <TrendingUp size={13} aria-hidden /> : <TrendingDown size={13} aria-hidden />}{change >= 0 ? "+" : "−"}{Math.abs(change)}%</span>}</strong>
      <small>{note}</small></div>
  );
}
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export default async function Dashboard() {
  const user = await currentUser();
  const now = new Date();
  const today = isoDate(now);
  const rich = can(user, "money.read");
  const db = getDb();
  const [w, ready, orders, low] = await Promise.all([
    waiting(today), readiness(),
    db.select({ id: salesOrders.id, no: salesOrders.no, due: salesOrders.dueDate, planned: salesOrders.plannedAt, total: salesOrders.total, customer: parties.name })
      .from(salesOrders).innerJoin(parties, eq(parties.id, salesOrders.customerId)).where(eq(salesOrders.status, "confirmed")).orderBy(asc(salesOrders.dueDate)),
    db.select().from(items).where(lt(items.qtyOnHand, items.reorderLevel)).orderBy(asc(items.name)).limit(5),
  ]);
  const [money, weeks, recent, before, activity] = rich ? await Promise.all([
    balances(), weeklySales(today), salesBetween(isoDate(addDays(now, -29)), today), salesBetween(isoDate(addDays(now, -59)), isoDate(addDays(now, -30))), latestActivity(6),
  ]) : [[], [], 0, 0, []];
  const net = (code: string) => money.find((b) => b.code === code)?.net ?? 0;
  const shippable = orders.filter((o) => { const r = ready.get(o.id); return r && r.ready === r.needed; }).length;

  const tasks = [
    can(user, "sales.write") && [w.drafts, "draft order", "to confirm", "/sales?status=draft", "sales"],
    can(user, "production.write") && [w.unplanned, "confirmed order", "to plan", "/sales?status=confirmed", "sales"],
    can(user, "production.write") && [w.toStart, "work order", "to start", "/production?status=planned", "work"],
    can(user, "production.write") && [w.running, "work order", "to finish", "/production?status=released", "work"],
    can(user, "purchasing.approve") && [w.approvals, "purchase order", "to approve", "/purchasing?status=draft", "purchase"],
    can(user, "purchasing.receive") && [w.arriving, "supplier order", "on the way", "/purchasing?status=approved", "purchase"],
    can(user, "money.write") && [w.overdue, "customer invoice", "overdue", "/money", "money"],
    can(user, "money.write") && [w.bills, "supplier bill", "to pay", "/money", "money"],
    can(user, "people.write") && [w.leave, "leave request", "to decide", "/people", "people"],
  ].filter((t): t is [number, string, string, string, Kind] => Boolean(t) && (t as [number])[0] > 0);

  return (
    <>
      <Head title="Dashboard">{showDate(now)}</Head>
      <div className="kpis">
        {rich ? <>
          <Kpi icon={Banknote} label="Sales, last 30 days" value={taka(recent)} note={`${taka(before)} in the 30 days before`} change={before > 0 ? Math.round((100 * (recent - before)) / before) : null} />
          <Kpi icon={Wallet} label="Cash and bank" value={taka(net("1000"))} note={`${taka(net("1100"))} still to collect`} />
          <Kpi icon={Boxes} label="Stock at cost" value={taka(net("1200"))} note={`${taka(net("1210"))} more in open jobs`} />
        </> : <>
          <Kpi icon={PackageCheck} label="Orders ready to ship" value={count(shippable)} note={`of ${plural(orders.length, "open order")}`} />
          <Kpi icon={Factory} label="Jobs in progress" value={count(w.running)} note={`${w.toStart} more planned`} />
          <Kpi icon={TriangleAlert} label="Items running low" value={count(w.low)} note="below their reorder level" />
        </>}
        <Kpi icon={ClipboardList} label="Open orders" value={taka(orders.reduce((s, o) => s + o.total, 0))} note={`${plural(orders.length, "order")}, ${shippable} ready to ship`} />
      </div>
      <div className="cols">
        <div>
          {rich && <SalesChart weeks={weeks} />}
          <section>
            <div className="card-top"><div><h2>Orders promised to customers</h2><p>Earliest date first. Stock is shared out in that order.</p></div><Link className="btn quiet" href="/sales">All orders<ChevronRight size={15} aria-hidden /></Link></div>
            {orders.length === 0 ? <Empty>No confirmed orders are open. New orders show here once they are confirmed.</Empty> : (
              <div className="scroll framed"><table>
                <thead><tr><th>Order</th><th>Customer</th><th>Promised</th><th>Ready to ship</th><th className="num">Total</th></tr></thead>
                <tbody>{orders.map((o) => {
                  const r = ready.get(o.id) ?? { ready: 0, needed: 1 };
                  const done = r.ready === r.needed;
                  return (
                    <tr key={o.id}><td><Slip kind="sales" no={o.no} href={`/sales/${o.id}`} /></td><td>{o.customer}</td><td className={`date ${o.due < today ? "alert" : ""}`}>{showDate(o.due)}</td>
                      <td><span className={`ready ${done ? "full" : ""}`} aria-hidden><i style={{ width: `${(100 * r.ready) / r.needed}%` }} /></span><small>{done ? "Everything is ready" : `${r.ready} of ${r.needed} ready${o.planned ? "" : ", not planned"}`}</small></td>
                      <td className="num">{taka(o.total)}</td></tr>
                  );
                })}</tbody>
              </table></div>
            )}
          </section>
        </div>
        <div>
          <section>
            <h2>Waiting for you</h2>
            {tasks.length === 0 ? <Empty>Nothing is waiting for you.</Empty> :
              <ul className="list">{tasks.map(([n, word, rest, href, kind]) => <li key={word + rest}><Tile kind={kind} /><Link className="go" href={href}>{plural(n, word)} {rest}</Link><ChevronRight size={16} className="muted" aria-hidden /></li>)}</ul>}
          </section>
          <section>
            <h2>Running low</h2>
            {low.length === 0 ? <Empty>Every item is above its reorder level.</Empty> :
              <ul className="list">{low.map((i) => <li key={i.id}><Tile kind="stock" /><div><Link className="go" href={`/stock/${i.id}`}>{i.name}</Link><small>{count(i.qtyOnHand)} of {count(i.reorderLevel)} {i.uom}</small></div><Status value="low" /></li>)}</ul>}
            {w.low > low.length && <p className="small" style={{ marginTop: ".75rem" }}><Link href="/stock">See all {w.low} low items</Link></p>}
          </section>
          {activity.length > 0 && <section><h2>Latest activity</h2><ul className="list">{activity.map((a) => <li key={a.id}><span className="face-dot" aria-hidden>{a.name.split(" ").map((x) => x[0]).join("").slice(0, 2)}</span><div>{a.action}<small>{a.docNo}, {showTime(a.at)}</small></div></li>)}</ul></section>}
        </div>
      </div>
    </>
  );
}
