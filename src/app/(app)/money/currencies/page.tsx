import { asc, ne } from "drizzle-orm";
import { changeRate } from "@/app/actions";
import { ActionForm } from "@/components/forms";
import { Crumbs, Head } from "@/components/ui";
import { currencies, getDb } from "@/db";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { can } from "@/lib/permissions";
import { allow } from "@/lib/session";

export const generateMetadata = pageTitle("Currencies");

export default async function Currencies() {
  const user = await allow("money.read");
  const { t, decimal } = await getI18n();
  const rows = await getDb().select().from(currencies).where(ne(currencies.code, "BDT")).orderBy(asc(currencies.code));
  return (
    <>
      <Crumbs href="/money" label={t("Money")} here={t("Currencies")} />
      <Head title={t("Currencies")}>{t("The books are kept in taka. Rates apply to new invoices and payments. A change between the two is booked as an exchange gain or loss.")}</Head>
      <section>{rows.map((c) => (
        <div className="trip" key={c.code}>
          <div className="trip-top"><strong>{t(c.name)} ({c.code})</strong><span>{t("1 {code} = {rate} taka", { code: c.code, rate: decimal(c.rate / 1e6) })}</span></div>
          {can(user, "money.write") && <ActionForm action={changeRate} label={t("Update rate")} className="row" keep><input type="hidden" name="code" value={c.code} /><label className="field"><span>{t("Taka for 1 {code}", { code: c.code })}</span><input key={c.rate} name="rate" inputMode="decimal" required defaultValue={c.rate / 1e6} /></label></ActionForm>}
        </div>
      ))}</section>
    </>
  );
}
