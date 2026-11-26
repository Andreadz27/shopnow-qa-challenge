import { test, expect } from "@playwright/test";
import { login, resetData } from "./helpers";
import { apiCheckout, apiLogin } from "./api-helpers";

test.beforeEach(async ({ request }) => {
  await resetData(request);
});

test("[BUG-01] a successful payment over $100 is not reported as failed in the UI", async ({ page }) => {
  test.setTimeout(45_000);
  await login(page);
  // Ergonomic chair = $129.00 (> $100 → the simulated processor takes ~4s)
  await page.goto("/product/8");
  await page.getByTestId("add-to-cart").click();
  await page.goto("/checkout");
  await page.getByTestId("shipping-name").fill("Ana Garcia");
  await page.getByTestId("shipping-address").fill("1234 Corrientes Ave");
  await page.getByTestId("card-number").fill("4242424242424242");
  await page.getByTestId("pay-button").click();

  // The order must be confirmed, not reported as a failed payment.
  await expect(page.getByTestId("order-success")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("checkout-error")).toHaveCount(0);
});

test("[BUG-01] if the UI says the payment failed, the user must not be charged", async ({ page }) => {
  test.setTimeout(45_000);
  await login(page);
  await page.goto("/product/8");
  await page.getByTestId("add-to-cart").click();
  await page.goto("/checkout");
  await page.getByTestId("shipping-name").fill("Ana Garcia");
  await page.getByTestId("shipping-address").fill("1234 Corrientes Ave");
  await page.getByTestId("card-number").fill("4242424242424242");
  await page.getByTestId("pay-button").click();

  // Wait for the UI outcome (success or error), then for the server to finish processing.
  await expect(page.getByTestId("order-success").or(page.getByTestId("checkout-error"))).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(2_000);

  const errorShown = (await page.getByTestId("checkout-error").count()) > 0;
  const payments = await (await page.request.get("/api/payments")).json();
  const chargedForChair = payments.some((p: { amount: number }) => p.amount === 129);
  // Consistency: "failed" in the UI ⇔ no charge on the backend.
  expect({ errorShown, chargedForChair }).not.toEqual({ errorShown: true, chargedForChair: true });
});

test("[BUG-03] checkout rejects zero, negative or fractional quantities", async ({ request }) => {
  await apiLogin(request);
  for (const quantity of [-1, 0, 0.5]) {
    const res = await apiCheckout(request, {
      items: [{ productId: 1, quantity: 1 }, { productId: 3, quantity }],
    });
    expect(res.status(), `quantity ${quantity}`).toBe(400);
  }
});

test("[BUG-03] a negative quantity cannot lower the total or add stock back", async ({ request }) => {
  await apiLogin(request);
  await apiCheckout(request, { items: [{ productId: 1, quantity: 1 }, { productId: 3, quantity: -1 }] });
  const product = await (await request.get("/api/products/3")).json();
  expect(product.stock).toBe(40);
});

test("[BUG-04] checkout returns 409 when the quantity exceeds the available stock", async ({ request }) => {
  await apiLogin(request);
  // Bluetooth headphones have stock 3
  const res = await apiCheckout(request, { items: [{ productId: 2, quantity: 10 }] });
  expect(res.status()).toBe(409);
  const product = await (await request.get("/api/products/2")).json();
  expect(product.stock).toBeGreaterThanOrEqual(0);
});

test("[BUG-05] checkout API rejects more than one coupon per purchase", async ({ request }) => {
  await apiLogin(request);
  for (const coupons of [["FLOCK10", "BIENVENIDA15"], ["FLOCK10", "FLOCK10"]]) {
    const res = await apiCheckout(request, { items: [{ productId: 4, quantity: 1 }], coupons });
    expect(res.status(), coupons.join("+")).toBe(400);
  }
});

test("[BUG-06] a lowercase coupon applies the same discount at checkout", async ({ request }) => {
  await apiLogin(request);
  const res = await apiCheckout(request, { items: [{ productId: 4, quantity: 1 }], coupons: ["flock10"] });
  expect(res.status()).toBe(201);
  const order = await res.json();
  expect(order.discount).toBe(3.99); // 10% of $39.90
  expect(order.total).toBe(35.91);
});

test("[BUG-10] shipping details accept accented letters and ñ", async ({ request }) => {
  await apiLogin(request);
  const res = await apiCheckout(request, {
    items: [{ productId: 1, quantity: 1 }],
    shipping: { name: "José Muñoz", address: "Av. Córdoba 1234" },
  });
  expect(res.status()).toBe(201);
});
