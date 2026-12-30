import { asc, eq } from "drizzle-orm";
import { OrderForm } from "@/components/forms";
import { Crumbs, Head } from "@/components/ui";
import { getDb, items, parties } from "@/db";
import { allow } from "@/lib/session";

export const metadata = { title: "New purchase order" };
export default async function NewPurchase() {
  await allow("purchasing.write");
  const db = getDb();
  const suppliers = await db.select().from(parties).where(eq(parties.kind, "supplier")).orderBy(asc(parties.name));
  const materials = await db.select().from(items).where(eq(items.kind, "raw")).orderBy(asc(items.name));
  return (
    <>
      <Crumbs href="/purchasing" label="Purchase orders" here="New" />
      <Head title="New purchase order">Accounts has to approve it before the goods can be received.</Head>
      <section><OrderForm kind="purchase" parties={suppliers} items={materials.map((p) => ({ id: p.id, name: p.name, uom: p.uom, price: p.buyPrice }))} /></section>
    </>
  );
}
