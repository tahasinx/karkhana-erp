import { asc, eq } from "drizzle-orm";
import { OrderForm } from "@/components/forms";
import { Crumbs, Head } from "@/components/ui";
import { getDb, items, parties } from "@/db";
import { addDays, isoDate } from "@/lib/format";
import { allow } from "@/lib/session";

export const metadata = { title: "New sales order" };
export default async function NewSale() {
  await allow("sales.write");
  const db = getDb();
  const customers = await db.select().from(parties).where(eq(parties.kind, "customer")).orderBy(asc(parties.name));
  const products = await db.select().from(items).where(eq(items.kind, "finished")).orderBy(asc(items.name));
  return (
    <>
      <Crumbs href="/sales" label="Sales orders" here="New" />
      <Head title="New sales order">It is saved as a draft. Nothing is made or bought until the order is confirmed.</Head>
      <section><OrderForm kind="sale" due={isoDate(addDays(new Date(), 14))} parties={customers} items={products.map((p) => ({ id: p.id, name: p.name, uom: p.uom, price: p.salePrice }))} /></section>
    </>
  );
}
