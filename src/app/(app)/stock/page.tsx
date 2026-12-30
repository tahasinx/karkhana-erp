import { asc } from "drizzle-orm";
import Link from "next/link";
import { Head, Status } from "@/components/ui";
import { getDb, items } from "@/db";
import { count, taka } from "@/lib/format";
import { can } from "@/lib/permissions";
import { currentUser } from "@/lib/session";

export const metadata = { title: "Stock" };
const GROUPS = [["finished", "Finished products"], ["component", "Parts made here"], ["raw", "Bought materials"]] as const;
export default async function Stock() {
  const user = await currentUser();
  const values = can(user, "money.read");
  const all = await getDb().select().from(items).orderBy(asc(items.name));
  return (
    <>
      <Head title="Stock">Open an item to see every movement behind its number.</Head>
      {GROUPS.map(([kind, title]) => (
        <section key={kind}><h2>{title}</h2><div className="scroll framed"><table>
          <thead><tr><th>Item</th><th className="num">In stock</th><th>Level</th><th className="num">Reorder below</th>{values && <th className="num">Value at cost</th>}</tr></thead>
          <tbody>{all.filter((i) => i.kind === kind).map((i) => (
            <tr key={i.id}><td><Link href={`/stock/${i.id}`}>{i.name}</Link><small>{i.sku}</small></td><td className={`num ${i.qtyOnHand < i.reorderLevel ? "alert" : ""}`}>{count(i.qtyOnHand)} {i.uom}</td><td><Status value={i.qtyOnHand < i.reorderLevel ? "low" : "ok"} /></td>
              <td className="num muted">{count(i.reorderLevel)}</td>{values && <td className="num">{taka(i.stockValue)}</td>}</tr>
          ))}</tbody>
        </table></div></section>
      ))}
    </>
  );
}
