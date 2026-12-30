import { and, asc, eq, lt } from "drizzle-orm";
import { Banknote, Boxes, ChevronRight, ClipboardList, Factory, PackageCheck, TrendingDown, TrendingUp, TriangleAlert, Wallet, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { Tile, type Kind } from "@/components/icons";
import { SalesChart } from "@/components/sales-chart";
import { Empty, Head, Slip, Status } from "@/components/ui";
import { getDb, items, parties, salesOrders } from "@/db";
import { addDays, isoDate } from "@/lib/format";
import { k } from "@/lib/i18n";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { toBase } from "@/lib/money";
import { can } from "@/lib/permissions";
import { currentUser } from "@/lib/session";
import { balances } from "@/services/money";
import { latestActivity, readiness, salesBetween, waiting, weeklySales } from "@/services/queries";

export const generateMetadata = pageTitle("Dashboard");

async function Kpi({ icon: Icon, label, value, note, change }: { icon: LucideIcon; label: string; value: string; note: string; change?: number | null }) {
  const { percent } = await getI18n();
  return (
    <div className="kpi"><span className="tile"><Icon size={16} aria-hidden /></span><p>{label}</p>
      <strong>{value}{change != null && <span className={`state ${change >= 0 ? "good" : "bad"}`}>{change >= 0 ? <TrendingUp size={13} aria-hidden /> : <TrendingDown size={13} aria-hidden />}{change >= 0 ? "+" : "−"}{percent(Math.abs(change) * 100)}</span>}</strong>
      <small>{note}</small></div>
  );
}

export default async function Dashboard() {
  const user = await currentUser();
  const { t, tn, n, cash, date, time } = await getI18n();
  const now = new Date();
  const today = isoDate(now);
  const rich = can(user, "money.read");
  const db = getDb();
  const [w, ready, orders, low] = await Promise.all([
    waiting(today), readiness(today),
    db.select({ id: salesOrders.id, no: salesOrders.no, due: salesOrders.dueDate, planned: salesOrders.plannedAt, readyOn: salesOrders.readyOn, currency: salesOrders.currency, rate: salesOrders.rate, total: salesOrders.total, customer: parties.name })
      .from(salesOrders).innerJoin(parties, eq(parties.id, salesOrders.customerId)).where(eq(salesOrders.status, "confirmed")).orderBy(asc(salesOrders.dueDate)),
    db.select().from(items).where(and(eq(items.active, true), lt(items.qtyOnHand, items.reorderLevel))).orderBy(asc(items.name)).limit(5),
  ]);
  const [money, weeks, recent, before, activity] = rich ? await Promise.all([
    balances(), weeklySales(today), salesBetween(isoDate(addDays(now, -29)), today), salesBetween(isoDate(addDays(now, -59)), isoDate(addDays(now, -30))), latestActivity(6),
  ]) : [[], [], 0, 0, []];
  const round = (paisa: number) => cash(Math.round(paisa / 100) * 100);
  const net = (code: string) => money.find((b) => b.code === code)?.net ?? 0;
  const shippable = orders.filter((o) => { const r = ready.get(o.id); return r && r.ready === r.needed; }).length;

  const tasks = ([
    [can(user, "sales.write"), w.drafts, k("{n} draft order to confirm"), k("{n} draft orders to confirm"), "/sales?status=draft", "sales"],
    [can(user, "production.write"), w.unplanned, k("{n} confirmed order to plan"), k("{n} confirmed orders to plan"), "/sales?status=confirmed", "sales"],
    [can(user, "sales.write") || can(user, "production.write"), w.risky, k("{n} promise at risk"), k("{n} promises at risk"), "/sales?status=confirmed", "sales"],
    [can(user, "production.write"), w.toStart, k("{n} work order to start"), k("{n} work orders to start"), "/production?status=planned", "work"],
    [can(user, "production.write"), w.running, k("{n} work order to finish"), k("{n} work orders to finish"), "/production?status=released", "work"],
    [can(user, "purchasing.approve"), w.approvals, k("{n} purchase order to approve"), k("{n} purchase orders to approve"), "/purchasing?status=draft", "purchase"],
    [can(user, "purchasing.receive"), w.arriving, k("{n} supplier order on the way"), k("{n} supplier orders on the way"), "/purchasing?status=approved", "purchase"],
    [can(user, "stock.move"), w.expiring, k("{n} batch about to expire"), k("{n} batches about to expire"), "/stock", "stock"],
    [can(user, "money.write"), w.overdue, k("{n} customer invoice overdue"), k("{n} customer invoices overdue"), "/money", "money"],
    [can(user, "money.write"), w.bills, k("{n} supplier bill to pay"), k("{n} supplier bills to pay"), "/money", "money"],
    [can(user, "people.write"), w.leave, k("{n} leave request to decide"), k("{n} leave requests to decide"), "/people", "people"],
  ] as [boolean, number, string, string, string, Kind][]).filter(([mine, many]) => mine && many > 0);

  return (
    <>
      <Head title={t("Dashboard")}>{date(now)}</Head>
      <div className="kpis">
        {rich ? <>
          <Kpi icon={Banknote} label={t("Sales, last 30 days")} value={round(recent)} note={t("{amount} in the 30 days before", { amount: round(before) })} change={before > 0 ? Math.round((100 * (recent - before)) / before) : null} />
          <Kpi icon={Wallet} label={t("Cash and bank")} value={round(net("1000"))} note={t("{amount} still to collect", { amount: round(net("1100")) })} />
          <Kpi icon={Boxes} label={t("Stock at cost")} value={round(net("1200"))} note={t("{amount} more in open jobs", { amount: round(net("1210")) })} />
        </> : <>
          <Kpi icon={PackageCheck} label={t("Orders ready to ship")} value={n(shippable)} note={tn("of {n} open order", "of {n} open orders", orders.length)} />
          <Kpi icon={Factory} label={t("Jobs in progress")} value={n(w.running)} note={t("{n} more planned", { n: w.toStart })} />
          <Kpi icon={TriangleAlert} label={t("Items running low")} value={n(w.low)} note={t("below their reorder level")} />
        </>}
        <Kpi icon={ClipboardList} label={t("Open orders")} value={round(orders.reduce((s, o) => s + toBase(o.total, o.rate), 0))} note={tn("{n} order, {ready} ready to ship", "{n} orders, {ready} ready to ship", orders.length, { ready: shippable })} />
      </div>
      <div className="cols">
        <div>
          {rich && <SalesChart weeks={weeks} />}
          <section>
            <div className="card-top"><div><h2>{t("Orders promised to customers")}</h2><p>{t("Earliest date first. Stock is shared out in that order.")}</p></div><Link className="btn quiet" href="/sales">{t("All orders")}<ChevronRight size={15} aria-hidden /></Link></div>
            {orders.length === 0 ? <Empty>{t("No confirmed orders are open. New orders show here once they are confirmed.")}</Empty> : (
              <div className="scroll framed"><table>
                <thead><tr><th>{t("Order")}</th><th>{t("Customer")}</th><th>{t("Promised")}</th><th>{t("Ready to ship")}</th><th className="num">{t("Total")}</th></tr></thead>
                <tbody>{orders.map((o) => {
                  const r = ready.get(o.id) ?? { ready: 0, needed: 1, delivered: 0 };
                  const done = r.ready === r.needed;
                  return (
                    <tr key={o.id}><td><Slip kind="sales" no={o.no} href={`/sales/${o.id}`} /></td><td>{o.customer}</td><td className={`date ${o.due < today ? "alert" : ""}`}>{date(o.due)}{o.readyOn && o.readyOn > o.due && <small className="alert">{t("Ready {date}", { date: { date: o.readyOn } })}</small>}</td>
                      <td><span className={`ready ${done ? "full" : ""}`} aria-hidden><i style={{ width: `${(100 * r.ready) / r.needed}%` }} /></span><small>{done ? t("Everything is ready") : t(o.planned ? "{ready} of {needed} ready" : "{ready} of {needed} ready, not planned", { ready: r.ready, needed: r.needed })}{r.delivered > 0 && `, ${t("{n} delivered", { n: r.delivered })}`}</small></td>
                      <td className="num">{cash(o.total, o.currency)}</td></tr>
                  );
                })}</tbody>
              </table></div>
            )}
          </section>
        </div>
        <div>
          <section>
            <h2>{t("Waiting for you")}</h2>
            {tasks.length === 0 ? <Empty>{t("Nothing is waiting for you.")}</Empty> :
              <ul className="list">{tasks.map(([, many, one, more, href, kind]) => <li key={one}><Tile kind={kind} /><Link className="go" href={href}>{tn(one, more, many)}</Link><ChevronRight size={16} className="muted" aria-hidden /></li>)}</ul>}
          </section>
          <section>
            <h2>{t("Running low")}</h2>
            {low.length === 0 ? <Empty>{t("Every item is above its reorder level.")}</Empty> :
              <ul className="list">{low.map((i) => <li key={i.id}><Tile kind="stock" /><div><Link className="go" href={`/stock/${i.id}`}>{i.name}</Link><small>{t("{n} of {all} {unit}", { n: i.qtyOnHand, all: i.reorderLevel, unit: t(i.uom) })}</small></div><Status value="low" /></li>)}</ul>}
            {w.low > low.length && <p className="small" style={{ marginTop: ".75rem" }}><Link href="/stock">{t("See all {n} low items", { n: w.low })}</Link></p>}
          </section>
          {activity.length > 0 && <section><h2>{t("Latest activity")}</h2><ul className="list">{activity.map((a) => <li key={a.id}><span className="face-dot" aria-hidden>{a.name.split(" ").map((x) => x[0]).join("").slice(0, 2)}</span><div>{t(a.action, a.params)}<small>{a.docNo}, {time(a.at)}</small></div></li>)}</ul></section>}
        </div>
      </div>
    </>
  );
}
