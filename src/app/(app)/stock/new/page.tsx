import { and, asc, eq } from "drizzle-orm";
import { ItemForm } from "@/components/record-forms";
import { Crumbs, Head } from "@/components/ui";
import { getDb, parties } from "@/db";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { allow } from "@/lib/session";

export const generateMetadata = pageTitle("New item");

export default async function NewItem() {
  await allow("items.write");
  const { t } = await getI18n();
  const suppliers = await getDb().select({ id: parties.id, name: parties.name }).from(parties).where(and(eq(parties.kind, "supplier"), eq(parties.active, true))).orderBy(asc(parties.name));
  return (
    <>
      <Crumbs href="/stock" label={t("Stock")} here={t("New")} />
      <Head title={t("New item")}>{t("For something you make, add its recipe on the next page.")}</Head>
      <section><ItemForm suppliers={suppliers} /></section>
    </>
  );
}
