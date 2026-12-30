import { asc, desc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { StepButton } from "@/components/forms";
import { ContactForm } from "@/components/record-forms";
import { Crumbs, DocTitle, Empty, History, Slip, Status } from "@/components/ui";
import { currencies, getDb, parties, purchaseOrders, salesOrders } from "@/db";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { toId } from "@/lib/params";
import { can } from "@/lib/permissions";
import { currentUser } from "@/lib/session";
import { openBalances } from "@/services/queries";

export const generateMetadata = pageTitle("Contact");

export default async function Contact({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  const { t, cash, date } = await getI18n();
  const id = toId((await params).id);
  const db = getDb();
  const [p] = await db.select().from(parties).where(eq(parties.id, id));
  if (!p) notFound();
  const open = (await openBalances()).get(id) ?? 0;
  const sells = p.kind === "customer";
  const table = sells ? salesOrders : purchaseOrders;
  const [orders, codes] = await Promise.all([
    db.select({ id: table.id, no: table.no, status: table.status, total: table.total, currency: table.currency, at: table.createdAt }).from(table)
      .where(eq(sells ? salesOrders.customerId : purchaseOrders.supplierId, id)).orderBy(desc(table.id)).limit(15),
    db.select({ code: currencies.code }).from(currencies).orderBy(asc(currencies.code)),
  ]);
  const write = can(user, sells ? "customers.write" : "suppliers.write");
  return (
    <>
      <Crumbs href="/contacts" label={t("Contacts")} here={p.name} />
      <div className="cols">
        <div>
          <article className="sheet">
            <div className="sheet-top"><DocTitle kind="contact" type={t(sells ? "Customer" : "Supplier")} no={p.name} /><Status value={p.active ? "active" : "archived"} /></div>
            <dl className="facts">
              <div><dt>{t("Phone")}</dt><dd>{p.phone}</dd></div><div><dt>{t("City")}</dt><dd>{p.city}</dd></div><div><dt>{t("Currency")}</dt><dd>{p.currency}</dd></div>
              <div><dt>{t("Payment terms")}</dt><dd>{t("{n} days", { n: p.termsDays })}</dd></div>
              {!sells && <div><dt>{t("Days to deliver")}</dt><dd>{t("{n} days", { n: p.leadDays })}</dd></div>}
              {can(user, "money.read") && <div><dt>{t(sells ? "Owes us" : "We owe")}</dt><dd>{cash(open)}</dd></div>}
            </dl>
            {write && <div className="acts">{p.active ? <StepButton name="archiveContact" id={id} label={t("Archive")} quiet /> : <StepButton name="restoreContact" id={id} label={t("Restore")} />}</div>}
          </article>
          {write && <section><h2>{t("Edit details")}</h2><ContactForm contact={p} kinds={[p.kind]} start={p.kind} currencies={codes.map((c) => c.code)} /></section>}
          <section><h2>{t("Orders")}</h2>
            {orders.length === 0 ? <Empty>{t("No orders yet.")}</Empty> : <div className="scroll framed"><table><thead><tr><th>{t("Order")}</th><th>{t("Date")}</th><th>{t("Status")}</th><th className="num">{t("Total")}</th></tr></thead>
              <tbody>{orders.map((o) => <tr key={o.id}><td><Slip kind={sells ? "sales" : "purchase"} no={o.no} href={`/${sells ? "sales" : "purchasing"}/${o.id}`} /></td><td className="date">{date(o.at)}</td><td><Status value={o.status} /></td><td className="num">{cash(o.total, o.currency)}</td></tr>)}</tbody></table></div>}
          </section>
        </div>
        <div className="side"><History docNo={`CONTACT-${id}`} /></div>
      </div>
    </>
  );
}
