import { expect, test, type Page } from "@playwright/test";

async function enterAs(page: Page, job: string) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByRole("button", { name: job, exact: true }).click();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: /^Today/ })).toBeVisible();
}

test("an order passes from sales to production to accounts", async ({ page }) => {
  await enterAs(page, "Sales");
  await expect(page.getByRole("link", { name: "Money" })).toHaveCount(0);
  await page.goto("/sales/new");
  await page.getByLabel("Customer").selectOption({ label: "Pedal House" });
  await page.getByLabel("Item").selectOption({ label: "Doel Cargo 26 (pcs)" });
  await page.getByLabel("Quantity").fill("3");
  await page.getByRole("button", { name: "Create sales order" }).click();
  await expect(page.getByRole("heading", { name: /^SO-/ })).toBeVisible();
  const order = page.url();
  await page.getByRole("button", { name: "Confirm order" }).click();
  await expect(page.getByText("Confirmed", { exact: true })).toBeVisible();

  await enterAs(page, "Production");
  await page.goto(order);
  await page.getByRole("button", { name: "Plan production and purchasing" }).click();
  await expect(page.getByRole("link", { name: /^WO-/ }).first()).toBeVisible();

  await enterAs(page, "Accounts");
  await page.goto("/money");
  const row = page.getByRole("row").filter({ hasText: "Uttara Kids Mart" });
  await row.getByRole("textbox").fill("999999999");
  await row.getByRole("button", { name: "Record payment" }).click();
  await expect(row.getByRole("alert")).toContainText("still open");
  await page.goto("/money/ledger");
  await expect(page.getByRole("heading", { name: "Every check agrees" })).toBeVisible();
});

test("pages stay closed to people without the role", async ({ page, request }) => {
  await page.goto("/money");
  await expect(page).toHaveURL(/login/);
  expect((await request.get("/api/export/journal")).status()).toBe(401);
  await enterAs(page, "Sales");
  await page.goto("/money/ledger");
  await expect(page).toHaveURL(/localhost:3000\/$/);
});
