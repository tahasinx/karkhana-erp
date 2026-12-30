import { changePassword } from "@/app/actions";
import { ActionForm } from "@/components/forms";
import { Head } from "@/components/ui";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { currentUser } from "@/lib/session";

export const generateMetadata = pageTitle("Change password");

export default async function Account() {
  await currentUser();
  const { t } = await getI18n();
  return (
    <>
      <Head title={t("Change password")}>{t("This signs you out on every other device.")}</Head>
      <section style={{ maxWidth: "28rem", marginInline: 0 }}>
        <ActionForm action={changePassword} label={t("Change password")}>
          <label className="field"><span>{t("Current password")}</span><input name="current" type="password" required autoComplete="current-password" maxLength={200} /></label>
          <label className="field"><span>{t("New password")}</span><input name="next" type="password" required minLength={10} maxLength={200} autoComplete="new-password" /></label>
          <label className="field"><span>{t("New password again")}</span><input name="again" type="password" required minLength={10} maxLength={200} autoComplete="new-password" /></label>
        </ActionForm>
      </section>
    </>
  );
}
