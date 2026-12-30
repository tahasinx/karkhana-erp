"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { RuleError } from "@/lib/errors";
import { parseTaka } from "@/lib/format";
import type { User } from "@/lib/permissions";
import { currentUser, endSession, startSession } from "@/lib/session";
import { signIn } from "@/services/auth";
import { transact, type Ctx } from "@/services/context";
import { findDocuments } from "@/services/queries";
import * as money from "@/services/money";
import * as people from "@/services/people";
import * as production from "@/services/production";
import * as purchasing from "@/services/purchasing";
import * as sales from "@/services/sales";

export type State = { error?: string; done?: string };

const id = z.coerce.number().int().positive();
const qty = z.coerce.number().int("Quantities must be whole numbers.").min(1, "Quantities start at 1.").max(1_000_000);
const day = z.iso.date("Choose a valid date.");
const amount = z.string().transform((v, c) => {
  const paisa = parseTaka(v);
  if (paisa !== null) return paisa;
  c.addIssue({ code: "custom", message: "Enter an amount in taka, such as 12,500 or 480.50." });
  return z.NEVER;
});

async function run(work: (user: User) => Promise<string | void>): Promise<State> {
  const user = await currentUser();
  try {
    const done = await work(user);
    revalidatePath("/", "layout");
    return { done: done ?? undefined };
  } catch (e) {
    if (e instanceof RuleError) return { error: e.message };
    if (e instanceof z.ZodError) return { error: e.issues[0]!.message };
    console.error(e);
    return { error: "This could not be saved. Nothing was changed. Try again." };
  }
}

const STEPS = {
  confirmSale: [sales.confirmSale, "Order confirmed."],
  cancelSale: [sales.cancelSale, "Order cancelled."],
  planSale: [sales.planSale, "Plan created."],
  deliverSale: [sales.deliverSale, "Delivered and invoiced."],
  approvePurchase: [purchasing.approvePurchase, "Purchase order approved."],
  cancelPurchase: [purchasing.cancelPurchase, "Purchase order cancelled."],
  receivePurchase: [purchasing.receivePurchase, "Goods received."],
  releaseWork: [production.releaseWork, "Work started."],
  completeWork: [production.completeWork, "Work finished."],
  cancelWork: [production.cancelWork, "Work order cancelled."],
  approveLeave: [(c: Ctx, n: number) => people.decideLeave(c, n, "approved"), "Leave approved."],
  rejectLeave: [(c: Ctx, n: number) => people.decideLeave(c, n, "rejected"), "Leave rejected."],
  payPayroll: [people.payPayroll, "Salaries paid."],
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
  partyId: z.coerce.number().int().positive("Choose who this order is with."),
  dueDate: day.optional(),
  lines: z.array(z.object({ itemId: z.coerce.number().int().positive("Choose an item on every line."), qty, unitPrice: amount })).max(50),
});

export async function createOrder(_: State, form: FormData) {
  let to = "";
  const state = await run(async (user) => {
    const items = form.getAll("item"), qtys = form.getAll("qty"), prices = form.getAll("price");
    const input = orderForm.parse({
      partyId: form.get("party"), dueDate: form.get("due") ?? undefined,
      lines: items.map((itemId, i) => ({ itemId, qty: qtys[i], unitPrice: prices[i] })),
    });
    if (form.get("kind") === "sale") {
      const dueDate = day.parse(input.dueDate);
      to = `/sales/${(await transact(user, (c) => sales.createSale(c, { customerId: input.partyId, dueDate, lines: input.lines }))).id}`;
    } else {
      to = `/purchasing/${(await transact(user, (c) => purchasing.createPurchase(c, { supplierId: input.partyId, lines: input.lines }))).id}`;
    }
  });
  if (to) redirect(to);
  return state;
}

export async function createWork(_: State, form: FormData) {
  return run(async (user) => {
    const input = z.object({ productId: id, qty }).parse({ productId: form.get("product"), qty: form.get("qty") });
    return `Created ${(await transact(user, (c) => production.createWork(c, input))).no}.`;
  });
}

export async function pay(_: State, form: FormData) {
  return run((user) => transact(user, (c) => money.payInvoice(c, id.parse(form.get("id")), amount.parse(form.get("amount")))));
}

export async function requestLeave(_: State, form: FormData) {
  return run(async (user) => {
    const input = z.object({ employeeId: id, fromDate: day, toDate: day, paid: z.boolean(), reason: z.string().trim().min(2, "Give a short reason.").max(200) })
      .parse({ employeeId: form.get("employee"), fromDate: form.get("from"), toDate: form.get("to"), paid: form.get("paid") === "on", reason: form.get("reason") });
    await transact(user, (c) => people.requestLeave(c, input));
    return "Leave request added.";
  });
}

export async function runPayroll(_: State, form: FormData) {
  return run(async (user) => {
    const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Choose a month.").parse(form.get("month"));
    return `Created ${(await transact(user, (c) => people.runPayroll(c, month))).no}.`;
  });
}

export async function login(_: State, form: FormData): Promise<State> {
  try {
    const input = z.object({ email: z.string().max(200), password: z.string().max(200) }).parse(Object.fromEntries(form));
    await startSession((await signIn(input.email, input.password)).id);
  } catch (e) {
    if (e instanceof RuleError || e instanceof z.ZodError) return { error: e instanceof RuleError ? e.message : "Enter your email and password." };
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
