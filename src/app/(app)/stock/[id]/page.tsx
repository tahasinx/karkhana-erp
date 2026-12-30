import { desc, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Crumbs, DocTitle, Empty, Status } from "@/components/ui";
import { bomLines, getDb, items, parties, stockMoves, users } from "@/db";
import { count, showTime, taka } from "@/lib/format";
import { can } from "@/lib/permissions";
import { currentUser } from "@/lib/session";

export default async function Item({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  const id = Number((await params).id);
  const db = getDb();
  const [row] = Number.isSafeInteger(id) && id < 2 ** 31 ? await db.select({ i: items, supplier: parties.name }).from(items).leftJoin(parties, eq(parties.id, items.supplierId)).where(eq(items.id, id)) : [];
  if (!row) notFound();
  const { i, supplier } = row;
  const [uses, usedIn, moves] = await Promise.all([
    db.select({ q: bomLines.qty, i: items }).from(bomLines).innerJoin(items, eq(items.id, bomLines.componentId)).where(eq(bomLines.productId, id)),
    db.select({ q: bomLines.qty, i: items }).from(bomLines).innerJoin(items, eq(items.id, bomLines.productId)).where(eq(bomLines.componentId, id)),
    db.select({ m: stockMoves, by: users.name }).from(stockMoves).innerJoin(users, eq(users.id, stockMoves.userId)).where(eq(stockMoves.itemId, id)).orderBy(desc(stockMoves.id)).limit(100),
  ]);
  const values = can(user, "money.read");
  let running = i.qtyOnHand;
  return (
    <>
      <Crumbs href="/stock" label="Stock" here={i.name} />
      <article className="sheet">
        <div className="sheet-top"><DocTitle kind="stock" type={i.sku} no={i.name} /><Status value={i.qtyOnHand < i.reorderLevel ? "low" : "ok"} as={i.qtyOnHand < i.reorderLevel ? "Below reorder level" : undefined} /></div>
        <dl className="facts" style={{ marginBottom: 0 }}>
          <div><dt>In stock</dt><dd>{count(i.qtyOnHand)} {i.uom}</dd></div><div><dt>Reorder below</dt><dd>{count(i.reorderLevel)} {i.uom}</dd></div>
          {values && i.qtyOnHand > 0 && <div><dt>Average cost each</dt><dd>{taka(Math.round(i.stockValue / i.qtyOnHand))}</dd></div>}
          {supplier && <div><dt>Bought from</dt><dd>{supplier}</dd></div>}
        </dl>
      </article>
      {[["Made from", uses], ["Used in", usedIn]].map(([title, list]) => (list as typeof uses).length > 0 && (
        <section key={title as string}><h2>{title as string}</h2><table><tbody>
          {(list as typeof uses).map(({ q, i: x }) => <tr key={x.id}><td><Link href={`/stock/${x.id}`}>{x.name}</Link></td><td className="num">{count(q)} {title === "Made from" ? x.uom : i.uom} for one</td></tr>)}
        </tbody></table></section>
      ))}
      <section><h2>Movements</h2>
        {moves.length === 0 ? <Empty>This item has not moved yet.</Empty> : (
          <div className="scroll"><table><thead><tr><th>When</th><th>What happened</th><th>By</th><th className="num">Change</th><th className="num">Balance</th></tr></thead>
            <tbody>{moves.map(({ m, by }) => {
              const after = running; running -= m.qty;
              return <tr key={m.id}><td className="date">{showTime(m.createdAt)}</td><td>{m.note}<small>{m.docNo}</small></td><td>{by}</td><td className="num">{m.qty > 0 ? "+" : "−"}{count(Math.abs(m.qty))}</td><td className="num">{count(after)}</td></tr>;
            })}</tbody></table></div>
        )}
      </section>
    </>
  );
}
