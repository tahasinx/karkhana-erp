import { asc, eq, sql } from "drizzle-orm";
import { Scale } from "lucide-react";
import Link from "next/link";
import { pay } from "@/app/actions";
import { PayForm } from "@/components/forms";
import { Empty, Head, Slip, Status } from "@/components/ui";
import { getDb, invoices, parties } from "@/db";
import { isoDate, showDate, taka } from "@/lib/format";
import { allow } from "@/lib/session";

export const metadata = { title: "Money" };
export default async function Money() {
  await allow("money.read");
  const today = isoDate(new Date());
  const rows = await getDb().select({ i: invoices, party: parties.name }).from(invoices).innerJoin(parties, eq(parties.id, invoices.partyId))
    .where(sql`${invoices.paid} < ${invoices.total}`).orderBy(asc(invoices.dueDate));
  const groups = [["receivable", "Customers owe us", "Record payment"], ["payable", "We owe suppliers", "Pay"]] as const;
  return (
    <>
      <Head title="Money" action={<Link className="btn quiet" href="/money/ledger"><Scale size={16} aria-hidden />Open the books</Link>} />
      {groups.map(([kind, title, label]) => {
        const list = rows.filter((r) => r.i.kind === kind);
        return (
          <section key={kind}><div className="card-top"><h2>{title}</h2><strong>{taka(list.reduce((s, { i }) => s + i.total - i.paid, 0))}</strong></div>
            {list.length === 0 ? <Empty>Nothing is open.</Empty> : (
              <div className="scroll framed"><table>
                <thead><tr><th>{kind === "receivable" ? "Invoice" : "Bill"}</th><th>{kind === "receivable" ? "Customer" : "Supplier"}</th><th>Due</th><th>Status</th><th className="num">Total</th><th className="num">Still open</th><th className="num">Payment, ৳</th></tr></thead>
                <tbody>{list.map(({ i, party }) => (
                  <tr key={i.id}><td><Slip kind="money" no={i.no} href={i.salesOrderId ? `/sales/${i.salesOrderId}` : `/purchasing/${i.purchaseOrderId}`} /></td><td>{party}</td>
                    <td className={`date ${i.dueDate < today ? "alert" : ""}`}>{showDate(i.dueDate)}</td><td><Status value={i.dueDate < today ? "overdue" : "open"} /></td><td className="num">{taka(i.total)}</td><td className="num">{taka(i.total - i.paid)}</td>
                    <td><PayForm action={pay} id={i.id} open={i.total - i.paid} label={label} /></td></tr>
                ))}</tbody>
              </table></div>
            )}
          </section>
        );
      })}
    </>
  );
}
