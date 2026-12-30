import { asc, eq, lt } from "drizzle-orm";
import Link from "next/link";
import { Empty, Head, Slip } from "@/components/ui";
import { getDb, items, parties, salesOrders } from "@/db";
import { count, isoDate, showDate, taka } from "@/lib/format";
import { can } from "@/lib/permissions";
import { currentUser } from "@/lib/session";
import { balances } from "@/services/money";
import { readiness, waiting } from "@/services/queries";

export default async function Today() {
  const user = await currentUser();
  const today = isoDate(new Date());
  const db = getDb();
  const [w, ready, orders, low] = await Promise.all([
    waiting(today), readiness(),
    db.select({ id: salesOrders.id, no: salesOrders.no, due: salesOrders.dueDate, planned: salesOrders.plannedAt, customer: parties.name })
      .from(salesOrders).innerJoin(parties, eq(parties.id, salesOrders.customerId)).where(eq(salesOrders.status, "confirmed")).orderBy(asc(salesOrders.dueDate)),
    db.select().from(items).where(lt(items.qtyOnHand, items.reorderLevel)).orderBy(asc(items.name)).limit(6),
  ]);
  const tasks = [
    can(user, "sales.write") && [w.drafts, "draft order| to confirm", "/sales"],
    can(user, "production.write") && [w.unplanned, "confirmed order| to plan", "/sales"],
    can(user, "production.write") && [w.toStart, "work order| to start", "/production"],
    can(user, "production.write") && [w.running, "work order| to finish", "/production"],
    can(user, "purchasing.approve") && [w.approvals, "purchase order| to approve", "/purchasing"],
    can(user, "purchasing.receive") && [w.arriving, "supplier order| on the way", "/purchasing"],
    can(user, "money.write") && [w.overdue, "customer invoice| overdue", "/money"],
    can(user, "money.write") && [w.bills, "supplier bill| to pay", "/money"],
    can(user, "people.write") && [w.leave, "leave request| to decide", "/people"],
  ].filter((t): t is [number, string, string] => Boolean(t) && (t as [number])[0] > 0);
  const money = can(user, "money.read") ? await balances() : [];

  return (
    <>
      <Head title={`Today, ${showDate(new Date())}`} />
      <div className="cols">
        <div>
          <section>
            <h2>Orders promised to customers</h2>
            {orders.length === 0 ? <Empty>No confirmed orders are open. New orders show here once they are confirmed.</Empty> : (
              <div className="scroll"><table>
                <thead><tr><th>Order</th><th>Customer</th><th>Promised</th><th>Ready to ship</th></tr></thead>
                <tbody>{orders.map((o) => {
                  const r = ready.get(o.id) ?? { ready: 0, needed: 1 };
                  const done = r.ready === r.needed;
                  return (
                    <tr key={o.id}>
                      <td><Slip kind="sales" no={o.no} href={`/sales/${o.id}`} /></td><td>{o.customer}</td>
                      <td className={`date ${o.due < today ? "alert" : ""}`}>{showDate(o.due)}</td>
                      <td><span className="ready" aria-hidden><i style={{ width: `${(100 * r.ready) / r.needed}%` }} /></span>
                        <small className={done ? "good" : undefined}>{done ? "Everything is ready" : `${r.ready} of ${r.needed} ready${o.planned ? "" : ", not planned yet"}`}</small></td>
                    </tr>
                  );
                })}</tbody>
              </table></div>
            )}
          </section>
          <section>
            <h2>Running low</h2>
            {low.length === 0 ? <Empty>Every item is above its reorder level.</Empty> : (
              <div className="scroll"><table>
                <thead><tr><th>Item</th><th className="num">In stock</th><th className="num">Reorder below</th></tr></thead>
                <tbody>{low.map((i) => <tr key={i.id}><td><Link href={`/stock/${i.id}`}>{i.name}</Link></td><td className="num">{count(i.qtyOnHand)} {i.uom}</td><td className="num muted">{count(i.reorderLevel)}</td></tr>)}</tbody>
              </table></div>
            )}
            {w.low > low.length && <p className="small" style={{ marginTop: ".75rem" }}><Link href="/stock">See all {w.low} low items</Link></p>}
          </section>
        </div>
        <div>
          <section>
            <h2>Waiting for you</h2>
            {tasks.length === 0 ? <Empty>Nothing is waiting for you.</Empty> :
              <ul className="todo">{tasks.map(([n, text, href]) => <li key={text}><b>{n}</b><Link href={href}>{text.replace("|", n === 1 ? "" : "s")}</Link></li>)}</ul>}
          </section>
          {money.length > 0 && (
            <section>
              <h2>Money</h2>
              <table><tbody>
                {["1000", "1100", "2000", "1200", "1210"].map((code) => {
                  const b = money.find((x) => x.code === code)!;
                  return <tr key={code}><td>{b.name}</td><td className="num">{taka(b.net)}</td></tr>;
                })}
              </tbody></table>
            </section>
          )}
        </div>
      </div>
    </>
  );
}
