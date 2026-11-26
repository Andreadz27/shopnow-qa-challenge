import { test, expect } from "@playwright/test";
import { resetData } from "./helpers";

test.beforeEach(async ({ request }) => {
  await resetData(request);
});

test("[BUG-07] a product added from the catalog stays in the cart after reloading", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("quick-add-3").click();
  await expect(page.getByTestId("catalog-message")).toBeVisible();
  await page.reload();
  await page.goto("/cart");
  await expect(page.getByTestId("cart-line-3")).toBeVisible();
});

test("[BUG-04] the catalog quick-add cannot put more units than the stock in the cart", async ({ page }) => {
  // Ergonomic chair has stock 2
  await page.goto("/");
  for (let i = 0; i < 3; i++) await page.getByTestId("quick-add-8").click();
  // In-app navigation (no reload) so this test is independent from BUG-07
  await page.getByTestId("nav-cart").click();
  await expect(page.getByTestId("cart-qty-8")).toHaveValue("2");
});

test("[BUG-04] adding twice from the detail page cannot exceed the stock", async ({ page }) => {
  // Bluetooth headphones have stock 3
  await page.goto("/product/2");
  await page.getByTestId("quantity-select").selectOption("3");
  await page.getByTestId("add-to-cart").click();
  await page.getByTestId("add-to-cart").click();
  await page.goto("/cart");
  await expect(page.getByTestId("cart-qty-2")).toHaveValue("3");
});

test("[BUG-06] a lowercase coupon code gives the same discount as uppercase", async ({ page }) => {
  await page.goto("/product/4"); // Urban backpack $39.90
  await page.getByTestId("add-to-cart").click();
  await page.goto("/cart");
  await page.getByTestId("coupon-input").fill("flock10");
  await page.getByTestId("coupon-apply").click();
  await expect(page.getByTestId("coupon-applied")).toBeVisible();
  await expect(page.getByTestId("cart-discount")).toHaveText("-$3.99");
  await expect(page.getByTestId("cart-total")).toHaveText("$35.91");
});

test("[BUG-05] a second coupon cannot be applied after reloading the cart", async ({ page }) => {
  await page.goto("/product/4");
  await page.getByTestId("add-to-cart").click();
  await page.goto("/cart");
  await page.getByTestId("coupon-input").fill("FLOCK10");
  await page.getByTestId("coupon-apply").click();
  await expect(page.getByTestId("coupon-applied")).toHaveCount(1);

  await page.reload();
  await page.getByTestId("coupon-input").fill("BIENVENIDA15");
  await page.getByTestId("coupon-apply").click();
  await expect(page.getByTestId("coupon-error")).toBeVisible();
  await expect(page.getByTestId("coupon-applied")).toHaveCount(1);
});

test("[BUG-08] line and cart totals are not truncated (3 × $8.35 = $25.05)", async ({ page }) => {
  await page.goto("/product/1");
  await page.getByTestId("quantity-select").selectOption("3");
  await page.getByTestId("add-to-cart").click();
  await page.goto("/cart");
  await expect(page.getByTestId("cart-line-total-1")).toHaveText("$25.05");
  await expect(page.getByTestId("cart-total")).toHaveText("$25.05");
});
