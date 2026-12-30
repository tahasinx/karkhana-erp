"use server";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { RuleError } from "@/lib/errors";
import { parseTaka } from "@/lib/format";
import { isLocale, k, toLatin } from "@/lib/i18n";
import { asMessage, m, type Message, type Text } from "@/lib/i18n/message";
import { LANGUAGE_COOKIE } from "@/lib/i18n/server";
import type { Role, User } from "@/lib/permissions";
import { UNITS } from "@/lib/units";
import { currentUser, endSession, startSession } from "@/lib/session";
import { signIn } from "@/services/auth";
import { transact, type Ctx } from "@/services/context";
import * as records from "@/services/records";
import { findDocuments } from "@/services/queries";
import * as money from "@/services/money";
import * as people from "@/services/people";
import * as production from "@/services/production";
import * as purchasing from "@/services/purchasing";
import * as sales from "@/services/sales";
import * as stock from "@/services/stock";

export type State = { error?: Message; done?: Message };

const id = z.coerce.number().int().positive();
const digits = (v: unknown) => (typeof v === "string" ? toLatin(v).replace(/[,\s]/g, "") : v);
const whole = z.preprocess(digits, z.coerce.number(k("Quantities must be whole numbers.")).int(k("Quantities must be whole numbers.")).max(1_000_000, k("That quantity is too large.")));
const qty = whole.refine((v) => v >= 1, k("Quantities start at 1."));
const day = z.iso.date(k("Choose a valid date."));
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, k("Choose a month."));
const reason = z.string().trim().min(2, k("Give a short reason.")).max(200);
const amount = z.string().transform((v, c) => {
  const minor = parseTaka(toLatin(v));
  if (minor !== null) return minor;
  c.addIssue({ code: "custom", message: k("Enter an amount such as 12,500 or 480.50.") });
  return z.NEVER;
});

async function run(work: (user: User) => Promise<Text | void>): Promise<State> {
  const user = await currentUser();
  try {
    const done = await work(user);
    revalidatePath("/", "layout");
    return { done: done ? asMessage(done) : undefined };
  } catch (e) {
    if (e instanceof RuleError) return { error: e.text };
    if (e instanceof z.ZodError) return { error: m(e.issues[0]!.message) };
    console.error(e);
    return { error: m("This could not be saved. Nothing was changed. Try again.") };
  }
}

const STEPS = {
  confirmSale: [sales.confirmSale, k("Order confirmed.")],
  cancelSale: [sales.cancelSale, k("Order cancelled.")],
  planSale: [sales.planSale, k("Plan created.")],
  closeSale: [sales.closeSale, k("Order closed.")],
  approvePurchase: [purchasing.approvePurchase, k("Purchase order approved.")],
  cancelPurchase: [purchasing.cancelPurchase, k("Purchase order cancelled.")],
  closePurchase: [purchasing.closePurchase, k("Order closed.")],
  releaseWork: [production.releaseWork, k("Work started.")],
  completeWork: [production.completeWork, k("Work finished.")],
  cancelWork: [production.cancelWork, k("Work order cancelled.")],
  approveLeave: [(c: Ctx, n: number) => people.decideLeave(c, n, "approved"), k("Leave approved.")],
  rejectLeave: [(c: Ctx, n: number) => people.decideLeave(c, n, "rejected"), k("Leave rejected.")],
  payPayroll: [people.payPayroll, k("Salaries paid.")],
  archiveItem: [(c: Ctx, n: number) => records.setItemActive(c, n, false), k("Item archived.")],
  restoreItem: [(c: Ctx, n: number) => records.setItemActive(c, n, true), k("Item restored.")],
  archiveContact: [(c: Ctx, n: number) => records.setContactActive(c, n, false), k("Contact archived.")],
  restoreContact: [(c: Ctx, n: number) => records.setContactActive(c, n, true), k("Contact restored.")],
  blockUser: [(c: Ctx, n: number) => records.setUserActive(c, n, false), k("Access removed.")],
  unblockUser: [(c: Ctx, n: number) => records.setUserActive(c, n, true), k("Access given.")],
} as const;
export type Step = keyof typeof STEPS;

export async function step(_: State, form: FormData) {
  return run(async (user) => {
    const name = z.enum(Object.keys(STEPS) as [Step, ...Step[]]).parse(form.get("step"));
    const [work, done] = STEPS[name];
    await transact(user, (ctx) => work(ctx, id.parse(form.get("id"))));
    return done;
  });
}

const orderForm = z.object({
  partyId: z.coerce.number().int().positive(k("Choose who this order is with.")),
  dueDate: day.optional(), expectedOn: day.optional(), warehouseId: id,
  lines: z.array(z.object({ itemId: z.coerce.number().int().positive(k("Choose an item on every line.")), qty, unitPrice: amount })).max(50),
});

export async function createOrder(_: State, form: FormData) {
  let to = "";
  const state = await run(async (user) => {
    const items = form.getAll("item"), qtys = form.getAll("qty"), prices = form.getAll("price");
    const input = orderForm.parse({
      partyId: form.get("party"), dueDate: form.get("due") ?? undefined, expectedOn: form.get("expected") ?? undefined, warehouseId: form.get("warehouse"),
      lines: items.map((itemId, i) => ({ itemId, qty: qtys[i], unitPrice: prices[i] })),
    });
    if (form.get("kind") === "sale") {
      const dueDate = day.parse(input.dueDate);
      to = `/sales/${(await transact(user, (c) => sales.createSale(c, { customerId: input.partyId, dueDate, warehouseId: input.warehouseId, lines: input.lines }))).id}`;
    } else {
      to = `/purchasing/${(await transact(user, (c) => purchasing.createPurchase(c, { supplierId: input.partyId, expectedOn: input.expectedOn, warehouseId: input.warehouseId, lines: input.lines }))).id}`;
    }
  });
  if (to) redirect(to);
  return state;
}

export async function createWork(_: State, form: FormData) {
  return run(async (user) => {
    const input = z.object({ productId: id, qty }).parse({ productId: form.get("product"), qty: form.get("qty") });
    return m("Created {no}.", { no: (await transact(user, (c) => production.createWork(c, input))).no });
  });
}

export async function pay(_: State, form: FormData) {
  return run((user) => transact(user, (c) => money.payInvoice(c, id.parse(form.get("id")), amount.parse(form.get("amount")))));
}

export async function requestLeave(_: State, form: FormData) {
  return run(async (user) => {
    const input = z.object({ employeeId: id, fromDate: day, toDate: day, paid: z.boolean(), reason })
      .parse({ employeeId: form.get("employee"), fromDate: form.get("from"), toDate: form.get("to"), paid: form.get("paid") === "on", reason: form.get("reason") });
    await transact(user, (c) => people.requestLeave(c, input));
    return "Leave request added.";
  });
}

/** Reads the per-line inputs of a delivery or receipt, named like qty-12. */
function pieces(form: FormData) {
  const wanted: sales.Quantities = new Map();
  const batches: purchasing.BatchInfo = new Map();
  for (const [name, value] of form) {
    const line = Number(/^qty-(\d+)$/.exec(name)?.[1]);
    if (!line) continue;
    const n = whole.refine((v) => v >= 0, k("Quantities cannot be negative.")).parse(value || "0");
    if (n === 0) continue;
    wanted.set(line, n);
    const expiry = form.get(`expiry-${line}`);
    batches.set(line, { supplierBatch: z.string().trim().max(60).parse(form.get(`batch-${line}`) ?? "") || undefined, expiresOn: expiry ? day.parse(expiry) : undefined });
  }
  return { wanted, batches, seen: z.coerce.number().int().parse(form.get("seen")) };
}

export async function deliver(_: State, form: FormData) {
  return run(async (user) => {
    const { wanted, seen } = pieces(form);
    await transact(user, (c) => sales.deliverSale(c, id.parse(form.get("id")), wanted, seen));
    return "Delivered and invoiced.";
  });
}
export async function receive(_: State, form: FormData) {
  return run(async (user) => {
    const { wanted, seen, batches } = pieces(form);
    await transact(user, (c) => purchasing.receivePurchase(c, id.parse(form.get("id")), wanted, seen, batches));
    return "Goods received and billed.";
  });
}
export async function returnGoods(_: State, form: FormData) {
  return run(async (user) => {
    const input = z.object({ line: id, qty, reason }).parse(Object.fromEntries(form));
    const no = await transact(user, (c) => form.get("kind") === "sale"
      ? sales.returnSale(c, { deliveryLineId: input.line, qty: input.qty, reason: input.reason, restock: form.get("restock") === "on" })
      : purchasing.returnPurchase(c, { receiptLineId: input.line, qty: input.qty, reason: input.reason }));
    return m("Return {no} is recorded and credited.", { no });
  });
}
export async function reschedule(_: State, form: FormData) {
  return run(async (user) => {
    await transact(user, (c) => purchasing.reschedule(c, id.parse(form.get("id")), day.parse(form.get("expected"))));
    return "Arrival date changed.";
  });
}
export async function transferStock(_: State, form: FormData) {
  return run(async (user) => {
    const input = z.object({ itemId: id, qty, fromId: id, toId: id }).parse(Object.fromEntries(form));
    return m("Moved on {no}.", { no: await transact(user, (c) => stock.transfer(c, input)) });
  });
}
export async function addWarehouse(_: State, form: FormData) {
  return run(async (user) => {
    const text = z.string().trim().min(2, k("Enter a name and a city.")).max(60);
    await transact(user, (c) => stock.createWarehouse(c, { name: text.parse(form.get("name")), city: text.parse(form.get("city")) }));
    return "Warehouse added.";
  });
}
export async function changeRate(_: State, form: FormData) {
  return run(async (user) => {
    const text = toLatin(String(form.get("rate"))).replace(/[,\s]/g, "");
    if (!/^\d{1,6}(\.\d{1,6})?$/.test(text) || Number(text) === 0) throw new RuleError("Enter a rate such as 122.50.");
    const [units = "0", part = ""] = text.split(".");
    await transact(user, (c) => money.setRate(c, z.string().length(3).parse(form.get("code")), Number(units) * 1_000_000 + Number(part.padEnd(6, "0"))));
    return "Rate updated.";
  });
}
export async function settleVat(_: State, form: FormData) {
  return run(async (user) => m("Settled as {no}.", { no: await transact(user, (c) => money.settleVat(c, month.parse(form.get("month")))) }));
}
export async function setLanguage(form: FormData) {
  const lang = form.get("lang");
  if (isLocale(lang)) (await cookies()).set(LANGUAGE_COOKIE, lang, { path: "/", maxAge: 31_536_000, sameSite: "lax" });
  revalidatePath("/", "layout");
}

export async function runPayroll(_: State, form: FormData) {
  return run(async (user) => {
    return m("Created {no}.", { no: (await transact(user, (c) => people.runPayroll(c, month.parse(form.get("month"))))).no });
  });
}

export async function login(_: State, form: FormData): Promise<State> {
  try {
    const input = z.object({ email: z.string().max(200), password: z.string().max(200) }).parse(Object.fromEntries(form));
    await startSession((await signIn(input.email, input.password)).id);
  } catch (e) {
    if (e instanceof RuleError || e instanceof z.ZodError) return { error: e instanceof RuleError ? e.text : m("Enter your email and password.") };
    throw e;
  }
  redirect("/dashboard");
}
export async function logout() {
  await endSession();
  redirect("/login");
}

/** Used by the command menu. Signed-in users only; money documents need the money role. */
export async function search(text: string) {
  const user = await currentUser();
  return findDocuments(user, z.string().trim().max(60).parse(text));
}

const name = z.string().trim().min(2, k("Enter a name.")).max(80);
const label = z.string().trim().min(2, k("Fill in every field.")).max(80);
const days = z.preprocess(digits, z.coerce.number(k("Enter a number of days.")).int(k("Enter a number of days.")).min(0, k("Enter a number of days.")).max(365, k("Enter a number of days.")));
const existing = (form: FormData) => (form.get("id") ? id.parse(form.get("id")) : null);
const orZero = (v: FormDataEntryValue | null) => amount.parse(v || "0");
const newPassword = z.string().max(200);
const role = z.enum(["admin", "sales", "purchasing", "production", "accounts", "hr"] satisfies Role[]);

/** Saves a record. A new one opens on its own page, an edited one stays where it is. */
async function save(form: FormData, work: (user: User, id: number | null) => Promise<{ id: number }>, page: string) {
  let to = "";
  const state = await run(async (user) => {
    const known = existing(form);
    const row = await work(user, known);
    if (!known) to = `${page}/${row.id}`;
    return "Saved.";
  });
  if (to) redirect(to);
  return state;
}

export async function saveContact(_: State, form: FormData) {
  return save(form, (user, known) => {
    const input = {
      kind: z.enum(["customer", "supplier"]).parse(form.get("kind")), name: name.parse(form.get("name")), phone: label.parse(form.get("phone")), city: label.parse(form.get("city")),
      currency: z.string().length(3, k("Choose a currency.")).parse(form.get("currency")), termsDays: days.parse(form.get("terms")), leadDays: days.parse(form.get("lead") ?? "3"), chargesVat: form.get("vat") === "on",
    };
    return transact(user, (c) => records.saveContact(c, known, input));
  }, "/contacts");
}

export async function saveItem(_: State, form: FormData) {
  return save(form, (user, known) => {
    const vatRate = orZero(form.get("vat"));
    if (vatRate > 10_000) throw new RuleError("Enter a VAT rate between 0 and 100.");
    const input = {
      sku: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9-]{1,23}$/, k("Codes use letters, digits and dashes, such as RIM-26.")).parse(form.get("sku")),
      name: name.parse(form.get("name")), kind: z.enum(["raw", "component", "finished"]).parse(form.get("kind")), uom: z.enum(UNITS).parse(form.get("uom")), vatRate,
      reorderLevel: whole.refine((v) => v >= 0, k("Quantities cannot be negative.")).parse(form.get("reorder") || "0"),
      salePrice: orZero(form.get("sale")), buyPrice: orZero(form.get("buy")), labourCost: orZero(form.get("labour")), makeDays: days.parse(form.get("days") ?? "1"),
      supplierId: form.get("supplier") ? id.parse(form.get("supplier")) : null,
    };
    return transact(user, (c) => records.saveItem(c, known, input));
  }, "/stock");
}

export async function saveRecipe(_: State, form: FormData) {
  return run(async (user) => {
    const amounts = form.getAll("qty");
    const lines = form.getAll("part").map((part, i) => ({ componentId: z.coerce.number().int().positive(k("Choose an item on every line.")).parse(part), qty: qty.parse(amounts[i]) }));
    await transact(user, (c) => records.saveRecipe(c, id.parse(form.get("id")), lines));
    return "Recipe saved.";
  });
}

export async function saveEmployee(_: State, form: FormData) {
  return save(form, (user, known) => {
    const input = {
      name: name.parse(form.get("name")), title: label.parse(form.get("title")), department: label.parse(form.get("department")),
      salary: amount.parse(form.get("salary")), joinedOn: day.parse(form.get("joined")), leftOn: form.get("left") ? day.parse(form.get("left")) : null,
    };
    return transact(user, (c) => records.saveEmployee(c, known, input));
  }, "/people");
}

export async function addUser(_: State, form: FormData) {
  return run(async (user) => {
    const input = { name: name.parse(form.get("name")), email: z.email(k("Enter a valid email address.")).max(200).parse(String(form.get("email")).trim()), role: role.parse(form.get("role")), password: newPassword.parse(form.get("password")) };
    return m("{name} can now sign in.", { name: (await transact(user, (c) => records.addUser(c, input))).name });
  });
}
export async function changeUser(_: State, form: FormData) {
  return run(async (user) => {
    await transact(user, (c) => records.changeUser(c, id.parse(form.get("id")), { role: role.parse(form.get("role")), password: newPassword.parse(form.get("password") ?? "") }));
    return "Saved.";
  });
}
export async function changePassword(_: State, form: FormData) {
  return run(async (user) => {
    if (form.get("next") !== form.get("again")) throw new RuleError("The two new passwords are not the same.");
    await transact(user, (c) => records.changeOwnPassword(c, newPassword.parse(form.get("current")), newPassword.parse(form.get("next"))));
    // The change ended every session, this one included, so start a fresh one here.
    await startSession(user.id);
    return "Password changed. Other devices are signed out.";
  });
}
