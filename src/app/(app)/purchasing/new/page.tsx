import { and, asc, desc, eq } from "drizzle-orm";
import { OrderForm } from "@/components/forms";
import { Crumbs, Head } from "@/components/ui";
import { currencies, getDb, items, parties, warehouses } from "@/db";
import { addDays, isoDate } from "@/lib/format";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { allow } from "@/lib/session";

export const generateMetadata = pageTitle("New purchase order");

export default async function NewPurchase() {
  await allow("purchasing.write");
  const { t } = await getI18n();
  const db = getDb();
  const [who, what, where] = await Promise.all([
    db.select({ id: parties.id, name: parties.name, currency: parties.currency, chargesVat: parties.chargesVat, rate: currencies.rate }).from(parties)
      .innerJoin(currencies, eq(currencies.code, parties.currency)).where(and(eq(parties.kind, "supplier"), eq(parties.active, true))).orderBy(asc(parties.name)),
    db.select({ id: items.id, name: items.name, uom: items.uom, price: items.buyPrice, vatRate: items.vatRate }).from(items).where(and(eq(items.kind, "raw"), eq(items.active, true))).orderBy(asc(items.name)),
    db.select({ id: warehouses.id, name: warehouses.name }).from(warehouses).orderBy(desc(warehouses.isFactory), asc(warehouses.name)),
  ]);
  return (
    <>
      <Crumbs href="/purchasing" label={t("Purchase orders")} here={t("New")} />
      <Head title={t("New purchase order")}>{t("Accounts has to approve it before the goods can be received.")}</Head>
      <section><OrderForm kind="purchase" due={isoDate(addDays(new Date(), 7))} parties={who} items={what} warehouses={where} /></section>
    </>
  );
}
