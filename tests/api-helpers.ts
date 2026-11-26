import { expect, type APIRequestContext } from "@playwright/test";
import { USERS } from "./helpers";

export const SHIPPING = { name: "Ana Garcia", address: "1234 Corrientes Ave" };
export const CARD_OK = { number: "4242424242424242" };

/** Logs in through the documented API; the `sid` cookie stays in the request context. */
export async function apiLogin(request: APIRequestContext, user = USERS.ana) {
  const res = await request.post("/api/login", { data: user });
  expect(res.status()).toBe(200);
}

export async function apiCheckout(
  request: APIRequestContext,
  body: { items: { productId: number; quantity: number }[]; coupons?: string[]; shipping?: object; card?: object },
) {
  return request.post("/api/checkout", {
    data: { coupons: [], shipping: SHIPPING, card: CARD_OK, ...body },
    timeout: 15_000,
  });
}
