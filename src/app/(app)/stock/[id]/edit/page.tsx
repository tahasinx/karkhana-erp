import { and, asc, eq, ne, or } from "drizzle-orm";
import { notFound } from "next/navigation";
import { StepButton } from "@/components/forms";
import { ItemForm, RecipeForm } from "@/components/record-forms";
import { Crumbs, Head, History } from "@/components/ui";
import { bomLines, getDb, items, parties, stockMoves } from "@/db";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { toId } from "@/lib/params";
import { can } from "@/lib/permissions";
import { allow } from "@/lib/session";

export const generateMetadata = pageTitle("Edit item");

export default async function EditItem({ params }: { params: Promise<{ id: string }> }) {
  const user = await allow("items.write");
  const { t } = await getI18n();
  const id = toId((await params).id);
  const db = getDb();
  const [item] = await db.select().from(items).where(eq(items.id, id));
  if (!item) notFound();
  const [suppliers, recipe, parts, moved, used] = await Promise.all([
    db.select({ id: parties.id, name: parties.name }).from(parties).where(and(eq(parties.kind, "supplier"), eq(parties.active, true))).orderBy(asc(parties.name)),
    db.select({ componentId: bomLines.componentId, qty: bomLines.qty }).from(bomLines).innerJoin(items, eq(items.id, bomLines.componentId)).where(eq(bomLines.productId, id)).orderBy(asc(items.name)),
    db.select({ id: items.id, name: items.name, uom: items.uom }).from(items).where(and(ne(items.id, id), ne(items.kind, "finished"), eq(items.active, true))).orderBy(asc(items.name)),
    db.select({ id: stockMoves.id }).from(stockMoves).where(eq(stockMoves.itemId, id)).limit(1),
    db.select({ id: bomLines.productId }).from(bomLines).where(or(eq(bomLines.productId, id), eq(bomLines.componentId, id))).limit(1),
  ]);
  return (
    <>
      <Crumbs href={`/stock/${id}`} label={item.name} here={t("Edit")} />
      <Head title={t("Edit {name}", { name: item.name })} action={item.active ? <StepButton name="archiveItem" id={id} label={t("Archive")} quiet /> : <StepButton name="restoreItem" id={id} label={t("Restore")} />} />
      <div className="cols">
        <div>
          <section><h2>{t("Details")}</h2><ItemForm item={item} locked={moved.length + used.length > 0} suppliers={suppliers} /></section>
          {item.kind !== "raw" && can(user, "recipes.write") && <section><div className="card-top"><div><h2>{t("Recipe")}</h2><p>{t("What goes into one. Jobs that have already started are not affected.")}</p></div></div><RecipeForm id={id} parts={parts} recipe={recipe} /></section>}
        </div>
        <div className="side"><History docNo={`ITEM-${id}`} /></div>
      </div>
    </>
  );
}
