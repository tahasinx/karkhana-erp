import { and, desc, eq, ilike, or } from "drizzle-orm";
import { Plus } from "lucide-react";
import Link from "next/link";
import { Empty, Filters, Head, Slip, Status, like, readFilters } from "@/components/ui";
import { getDb, parties, salesOrders } from "@/db";
import { showDate, taka } from "@/lib/format";
import { can } from "@/lib/permissions";
import { currentUser } from "@/lib/session";

export const metadata = { title: "Sales" };
const TABS: [string, string][] = [["draft", "Draft"], ["confirmed", "Confirmed"], ["delivered", "Delivered"], ["cancelled", "Cancelled"]];

export default async function Sales({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await currentUser();
  const { q, status } = await readFilters(searchParams, TABS.map(([v]) => v));
  const rows = await getDb().select({ o: salesOrders, customer: parties.name, city: parties.city }).from(salesOrders)
    .innerJoin(parties, eq(parties.id, salesOrders.customerId)).where(and(status ? eq(salesOrders.status, status as typeof salesOrders.$inferSelect.status) : undefined, q ? or(ilike(salesOrders.no, like(q)), ilike(parties.name, like(q))) : undefined))
    .orderBy(desc(salesOrders.id)).limit(100);
  return (
    <>
      <Head title="Sales orders" action={can(user, "sales.write") && <Link className="btn" href="/sales/new"><Plus size={16} aria-hidden />New sales order</Link>}>From the first draft to the delivered goods.</Head>
      <section>
        <Filters base="/sales" q={q} status={status} tabs={TABS} hint="Search order or customer" />
        {rows.length === 0 ? <Empty>No orders match. Clear the search or choose another status.</Empty> : <div className="scroll framed"><table>
        <thead><tr><th>Order</th><th>Customer</th><th>Promised</th><th>Status</th><th className="num">Total</th></tr></thead>
        <tbody>{rows.map(({ o, customer, city }) => (
          <tr key={o.id}><td><Slip kind="sales" no={o.no} href={`/sales/${o.id}`} /></td><td>{customer}<small>{city}</small></td><td className="date">{showDate(o.dueDate)}</td>
            <td><Status value={o.status} as={o.status === "confirmed" && !o.plannedAt ? "Confirmed, not planned" : undefined} /></td><td className="num">{taka(o.total)}</td></tr>
        ))}</tbody>
      </table></div>}
      </section>
    </>
  );
}
