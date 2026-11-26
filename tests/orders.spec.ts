import { test, expect } from "@playwright/test";
import { login, resetData, USERS } from "./helpers";
import { apiLogin } from "./api-helpers";

test.beforeEach(async ({ request }) => {
  await resetData(request);
});

test("[BUG-02] a user cannot read another user's order through the API", async ({ request }) => {
  await apiLogin(request, USERS.ana);
  // Order #3 belongs to Bruno (seed data)
  const res = await request.get("/api/orders/3");
  expect(res.status()).toBe(404);
});

test("[BUG-02] a user cannot open another user's order in the UI", async ({ page }) => {
  await login(page, USERS.ana);
  await page.goto("/orders/3");
  await expect(page.getByTestId("order-error")).toBeVisible();
  await expect(page.getByTestId("order-shipping")).toHaveCount(0);
});

test("[BUG-09] the order date is shown in Argentina time", async ({ page }) => {
  // Seed order #2: 2026-10-15T02:30Z = 14 Oct 2026, 23:30 in Buenos Aires
  await login(page, USERS.ana);
  await page.goto("/orders/2");
  await expect(page.getByTestId("order-date")).toHaveText("Date: 10/14/2026 · 23:30");
  await page.goto("/orders");
  await expect(page.getByTestId("order-row-2")).toContainText("10/14/2026");
});
