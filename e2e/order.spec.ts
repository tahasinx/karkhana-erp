import { expect, test, type Page } from "@playwright/test";

test.use({ locale: "en-GB" });

async function enterAs(page: Page, job: string) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByRole("button", { name: job, exact: true }).click();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
}

test("an order passes from sales to production to accounts", async ({ page }) => {
  await enterAs(page, "Sales");
  await expect(page.getByRole("link", { name: "Money", exact: true })).toHaveCount(0);
  await page.goto("/sales/new");
  await page.getByLabel("Customer").selectOption({ label: "Pedal House" });
  await page.getByRole("combobox", { name: "Item" }).selectOption({ label: "Doel Cargo 26 (pcs)" });
  await page.getByLabel("Quantity").fill("3");
  await page.getByRole("button", { name: "Create sales order" }).click();
  await expect(page.getByRole("heading", { name: /^SO-/ })).toBeVisible();
  const order = page.url();
  await page.getByRole("button", { name: "Confirm order" }).click();
  await expect(page.getByText("Order confirmed.").or(page.locator(".sheet-top .state", { hasText: "Confirmed" }))).toBeVisible();

  await enterAs(page, "Production");
  await page.goto(order);
  await page.getByRole("button", { name: "Plan production and purchasing" }).click();
  await expect(page.getByRole("link", { name: /^WO-/ }).first()).toBeVisible();

  await page.getByRole("textbox", { name: /^Quantity, Doel/ }).fill("1");
  await page.getByRole("button", { name: "Deliver and invoice" }).click();
  await expect(page.getByText("Partly delivered")).toBeVisible();
  await expect(page.getByText(/^DN-/)).toBeVisible();

  await enterAs(page, "Accounts");
  await page.goto("/money");
  const row = page.getByRole("row").filter({ hasText: "Uttara Kids Mart" }).first();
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
  await expect(page).toHaveURL(/dashboard$/);
});

test("the landing page leads to sign in, and search finds documents", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Open the demo" }).first().click();
  await expect(page).toHaveURL(/login/);
  await enterAs(page, "Managing director");
  await page.keyboard.press("Control+k");
  await page.getByRole("textbox", { name: "Search" }).fill("spoke");
  await page.getByRole("link", { name: /Spoke with nipple/ }).click();
  await expect(page.getByRole("heading", { name: "Spoke with nipple" })).toBeVisible();
});

test("the whole interface switches to Bangla and back", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "বাংলা" }).click();
  await expect(page.getByRole("heading", { name: "এক অর্ডারেই চলুক পুরো কারখানা" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "bn");
  await page.goto("/login");
  await page.getByRole("button", { name: "হিসাব বিভাগ", exact: true }).click();
  await page.getByRole("button", { name: "সাইন ইন" }).click();
  await expect(page.getByRole("heading", { name: "ড্যাশবোর্ড" })).toBeVisible();
  await page.goto("/money");
  const row = page.getByRole("row").filter({ hasText: "Uttara Kids Mart" }).first();
  await row.getByRole("textbox").fill("৯৯,৯৯,৯৯,৯৯৯");
  await row.getByRole("button", { name: "প্রাপ্তি লিখুন" }).click();
  await expect(row.getByRole("alert")).toContainText("বাকি আছে");
  await page.getByRole("button", { name: "English" }).click();
  await expect(page.getByRole("heading", { name: "Money" })).toBeVisible();
});

test("a new item, recipe, customer and user can be added, and mistakes keep what was typed", async ({ page }) => {
  const mark = String(Date.now()).slice(-6);
  await enterAs(page, "Managing director");
  await page.goto("/stock/new");
  await page.getByLabel("Type").selectOption({ label: "Finished product" });
  await page.getByLabel("Name").fill(`Moyna ${mark}`);
  await page.getByLabel("Code").fill("SHAPLA-26");
  await page.getByLabel("Selling price").fill("11,500");
  await page.getByRole("button", { name: "Add item" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("already in use");
  await expect(page.getByLabel("Name")).toHaveValue(`Moyna ${mark}`);
  await page.getByLabel("Code").fill(`MOYNA-${mark}`);
  await page.getByRole("button", { name: "Add item" }).click();
  await expect(page.getByText("no recipe yet")).toBeVisible();
  await page.getByRole("link", { name: "Edit", exact: true }).click();
  await page.getByRole("combobox", { name: "Material" }).selectOption({ label: "Painted frame 26 inch" });
  await page.getByRole("button", { name: "Save recipe" }).click();
  await expect(page.getByText("Recipe saved.")).toBeVisible();

  await page.goto("/contacts?q=Uttara");
  await expect(page.getByRole("row", { name: /Uttara Kids Mart/ })).toContainText(/৳[1-9]/);
  await page.goto("/contacts/new");
  await page.getByLabel("Name").fill(`Riders ${mark}`);
  await page.getByLabel("Phone").fill("01700-000000");
  await page.getByLabel("City").fill("Khulna");
  await page.getByRole("button", { name: "Add contact" }).click();
  await expect(page.getByRole("heading", { name: `Riders ${mark}` })).toBeVisible();

  await page.goto("/team");
  await page.getByLabel("Name").fill("Nadia Rahman");
  await page.getByLabel("Email").fill(`nadia${mark}@example.test`);
  await page.getByLabel("First password").fill("a long password");
  await page.getByRole("button", { name: "Add user" }).click();
  await expect(page.getByText("can now sign in")).toBeVisible();

  const signIn = async (password: string) => {
    await page.context().clearCookies();
    await page.goto("/login");
    await page.getByLabel("Email").fill(`nadia${mark}@example.test`);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  };
  await signIn("a long password");
  await page.goto("/team");
  await expect(page).toHaveURL(/dashboard$/);
  const old = await page.context().cookies();
  await page.goto("/account");
  await page.getByLabel("Current password").fill("a long password");
  await page.getByLabel("New password", { exact: true }).fill("a longer password");
  await page.getByLabel("New password again").fill("a longer password");
  await page.getByRole("button", { name: "Change password" }).last().click();
  await expect(page.getByText("Password changed.")).toBeVisible();
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  // The session from before the change is dead.
  await page.context().addCookies(old);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/login/);
});
