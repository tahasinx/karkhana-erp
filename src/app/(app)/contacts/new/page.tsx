import { asc } from "drizzle-orm";
import { redirect } from "next/navigation";
import { ContactForm } from "@/components/record-forms";
import { Crumbs, Head } from "@/components/ui";
import { currencies, getDb } from "@/db";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { can } from "@/lib/permissions";
import { currentUser } from "@/lib/session";

export const generateMetadata = pageTitle("New contact");

export default async function NewContact() {
  const user = await currentUser();
  const { t } = await getI18n();
  const kinds = [...(can(user, "customers.write") ? ["customer" as const] : []), ...(can(user, "suppliers.write") ? ["supplier" as const] : [])];
  if (!kinds[0]) redirect("/contacts");
  const codes = await getDb().select({ code: currencies.code }).from(currencies).orderBy(asc(currencies.code));
  return (
    <>
      <Crumbs href="/contacts" label={t("Contacts")} here={t("New")} />
      <Head title={t("New contact")} />
      <section><ContactForm kinds={kinds} start={kinds[0]} currencies={codes.map((c) => c.code)} /></section>
    </>
  );
}
