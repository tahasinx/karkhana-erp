import { desc, eq } from "drizzle-orm";
import Link from "next/link";
import { Head, Slip, Status } from "@/components/ui";
import { getDb, parties, salesOrders } from "@/db";
import { showDate, taka } from "@/lib/format";
import { can } from "@/lib/permissions";
import { currentUser } from "@/lib/session";

export const metadata = { title: "Sales" };
export default async function Sales() {
  const user = await currentUser();
  const rows = await getDb().select({ o: salesOrders, customer: parties.name, city: parties.city }).from(salesOrders)
    .innerJoin(parties, eq(parties.id, salesOrders.customerId)).orderBy(desc(salesOrders.id)).limit(100);
  return (
    <>
      <Head title="Sales orders" action={can(user, "sales.write") && <Link className="btn" href="/sales/new">New sales order</Link>} />
      <div className="scroll"><table>
        <thead><tr><th>Order</th><th>Customer</th><th>Promised</th><th>Status</th><th className="num">Total</th></tr></thead>
        <tbody>{rows.map(({ o, customer, city }) => (
          <tr key={o.id}><td><Slip kind="sales" no={o.no} href={`/sales/${o.id}`} /></td><td>{customer}<small>{city}</small></td><td className="date">{showDate(o.dueDate)}</td>
            <td><Status value={o.status} as={o.status === "confirmed" && !o.plannedAt ? "Confirmed, not planned" : undefined} /></td><td className="num">{taka(o.total)}</td></tr>
        ))}</tbody>
      </table></div>
    </>
  );
}
