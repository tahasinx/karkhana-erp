import { eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { StepButton } from "@/components/forms";
import { Chain, Crumbs, DocTitle, History, Status, Steps } from "@/components/ui";
import { bomLines, getDb, items, salesOrders, workOrders } from "@/db";
import { count, showDate, taka } from "@/lib/format";
import { can } from "@/lib/permissions";
import { currentUser } from "@/lib/session";
import { historyOf } from "@/services/queries";

export default async function Work({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  const id = Number((await params).id);
  const db = getDb();
  const [row] = Number.isSafeInteger(id) && id < 2 ** 31 ? await db.select({ w: workOrders, product: items, so: salesOrders }).from(workOrders)
    .innerJoin(items, eq(items.id, workOrders.productId)).leftJoin(salesOrders, eq(salesOrders.id, workOrders.salesOrderId)).where(eq(workOrders.id, id)) : [];
  if (!row) notFound();
  const { w, product, so } = row;
  const bom = await db.select({ b: bomLines, i: items }).from(bomLines).innerJoin(items, eq(items.id, bomLines.componentId)).where(eq(bomLines.productId, w.productId));
  const planned = w.status === "planned";
  const cost = w.materialCost + w.labourCost;
  return (
    <>
      <Crumbs href="/production" label="Work orders" here={w.no} />
      <div className="cols">
      <article className="sheet">
        <div className="sheet-top"><DocTitle kind="work" type="Work order" no={w.no} /><Status value={w.status} /></div>
        {w.status !== "cancelled" && <Steps names={["Planned", "Started", "Finished"]} done={{ planned: 1, released: 2, completed: 3 }[w.status]} />}
        <dl className="facts">
          <div><dt>Make</dt><dd>{count(w.qty)} × {product.name}</dd></div>
          <div><dt>Created</dt><dd>{showDate(w.createdAt)}</dd></div>
          {w.releasedAt && <div><dt>Started</dt><dd>{showDate(w.releasedAt)}</dd></div>}
          {w.completedAt && <div><dt>Finished</dt><dd>{showDate(w.completedAt)}</dd></div>}
          {w.materialCost > 0 && <div><dt>Materials used</dt><dd>{taka(w.materialCost)}</dd></div>}
          {w.status === "completed" && <div><dt>Cost each, with labour</dt><dd>{taka(Math.round(cost / w.qty))}</dd></div>}
        </dl>
        <div className="scroll"><table>
          <thead><tr><th>Material</th><th className="num">For one</th><th className="num">For this job</th>{planned && <th className="num">In stock</th>}</tr></thead>
          <tbody>{bom.map(({ b, i }) => (
            <tr key={i.id}><td><Link href={`/stock/${i.id}`}>{i.name}</Link></td><td className="num">{count(b.qty)} {i.uom}</td><td className="num">{count(b.qty * w.qty)} {i.uom}</td>
              {planned && <td className={`num ${i.qtyOnHand < b.qty * w.qty ? "alert" : ""}`}>{count(i.qtyOnHand)} {i.uom}</td>}</tr>
          ))}</tbody>
        </table></div>
        {can(user, "production.write") && <div className="acts">
          {planned && <><StepButton name="releaseWork" id={id} label="Start work" /><StepButton name="cancelWork" id={id} label="Cancel work order" quiet /></>}
          {w.status === "released" && <StepButton name="completeWork" id={id} label="Finish work" />}
        </div>}
      </article>
      <div className="side">
      {so && <Chain title="Made for" links={[{ kind: "sales", no: so.no, href: `/sales/${so.id}`, what: `Promised for ${showDate(so.dueDate)}`, status: so.status }]} />}
      <History rows={await historyOf(w.no)} />
      </div>
      </div>
    </>
  );
}
