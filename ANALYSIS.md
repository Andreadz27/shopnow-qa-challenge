# Spec analysis

## Questions for the PO (prioritized)

1. **Payment vs. order atomicity:** if the payment is approved but the client never receives the response (timeout, network drop), what must the user see? Is there an idempotency key / "pending" state, or should the order be shown as confirmed later? *(Directly related to user report 1 / BUG-01.)*
2. **Stock:** is stock reserved when the product is added to the cart, or only validated at checkout? If two users buy the last unit, who wins and what message does the loser see? What happens to a cart line whose stock dropped after it was added?
3. **Who can see an order?** I assume only its owner (and maybe an admin role). Is there any admin/support role that should see all orders? *(BUG-02.)*
4. **Coupons:** besides "one per purchase" and case-insensitivity — do coupons expire, have minimum amounts, single-use per user, or apply to specific categories? Is the discount applied before or after shipping (there is no shipping cost in the spec — is shipping free?)
5. **Rounding rules:** how is the discount rounded (half-up, banker's)? Is the per-line total rounded, or only the order total? *(BUG-08.)*
6. **Cart persistence:** "persists even if the user closes the browser" — per device (localStorage) or per account (server-side, shared across devices)? What happens to the anonymous cart when the user logs in, and on logout?
7. **Shipping data validation:** which characters are valid in name/address? Spanish names (á, é, ñ, ü) and addresses ("Av. Córdoba 1234, 3° B") are the norm in Argentina. *(BUG-10.)*
8. **Card validation:** only "16 digits", or also Luhn, expiry date, CVV, brand? Amex has 15 digits — is it supported?
9. **Confirmation email:** content, sender, what happens if sending fails (does the order still succeed?), retries.
10. **Dates:** the spec says "Argentina time" — which format (DD/MM/YYYY is the local norm, but the app shows MM/DD/YYYY)? Should *My payments* also show date and time?
11. **Quantity limits:** is there a max per order besides stock? The detail page caps the selector at 10 — is that a business rule?
12. **Search:** exact substring, case/accent-insensitive, does it search descriptions too? Combined with category = AND?

## Ambiguities found

- "Users can't buy more than the available stock" — doesn't say where it is enforced (add to cart, cart edit, checkout) or what message is shown.
- "Only one coupon per purchase" — the rule is described for the UI only; nothing says the backend must enforce it.
- "The discount is a percentage of the subtotal" — no rounding rule, no cap.
- "The cart persists" — scope (device vs. account) and duration not defined; also not defined whether the applied coupon persists.
- "Must log in before paying" — what happens to the cart after login; whether the user is returned to checkout.
- "On confirmation, the payment is processed and the order is created" — order of operations and failure handling are not defined (payment OK + order fails, or response lost).
- "Totals are shown in dollars with two decimals" — currency symbol, thousands separator and rounding are not specified.
- "They can also see their payments" — which fields (date? status? declined payments too?).
- "Dates and times in Argentina time" — format not defined, and it's unclear whether it applies to payments too.
- Declined payments: should they be recorded and visible in *My payments*?

## Assumptions I make to move forward

- An order and its payment belong to the user who created them; any other user must get `404` (not `403`, to avoid leaking IDs).
- Stock is validated **at least** at checkout (the API documents `409 out of stock`) and the UI must never let the cart exceed the stock it knows.
- Quantities are positive integers (≥ 1), in UI and API.
- "One coupon per purchase" is a business rule, so it must be enforced by the backend too (the API accepts an array, but more than one must be rejected).
- Money is rounded half-up to cents (3 × $8.35 = $25.05).
- Argentina time = `America/Argentina/Buenos_Aires` (UTC-3, no DST) for **both** date and time. I keep the app's MM/DD/YYYY format and only flag the format as a PO question.
- Shipping name/address must accept Spanish characters; the exact allowed set is a PO question.
- If the UI tells the user a payment failed, the user must not have been charged (UI and backend must be consistent).
- **Not verifiable locally** (written as assumptions, not bugs): the confirmation email (there is no mail service — the UI only says "we sent you an email"), the real payment processor, and cart persistence across devices.
- The provided test `tests/cart.spec.ts` ("the cart total is calculated correctly") only checks that elements are visible and never asserts the amount, so it would pass with a wrong total. I didn't change it (it belongs to the team); BUG-08 has a test that checks the real value.
