# Bugs found

Sorted by priority (most important first). All bugs were reproduced on a fresh install (`npm run reset`) through the UI and/or the documented API. Every bug has at least one automated test that fails today and passes once the bug is fixed (I checked this with temporary fixes, which I then reverted — see `ai/README.md`).

| ID | Title | Source | Severity | Priority |
|---|---|---|---|---|
| BUG-01 | Payments over $100 show "failed" but the user is charged | Report 1 | Critical | P1 |
| BUG-02 | Any logged-in user can read any other user's order (IDOR) | Me | Critical | P1 |
| BUG-03 | Checkout accepts negative, zero and fractional quantities | Me | Critical | P1 |
| BUG-04 | Stock is not enforced (API checkout, catalog quick-add, detail page) | Me | High | P1 |
| BUG-05 | More than one coupon can be applied (API, and UI after reload) | Me | High | P1 |
| BUG-06 | Lowercase coupon is "accepted" but gives 0% discount | Report 2 | High | P2 |
| BUG-07 | Products added from the catalog disappear on reload | Report 3 | High | P2 |
| BUG-08 | Line totals are truncated, so amounts are off by $0.01 | Me | Medium | P2 |
| BUG-09 | Order date uses UTC, so it is wrong for orders after 21:00 AR time | Me | Medium | P3 |
| BUG-10 | Shipping details reject accents and ñ with a misleading error | Me | Medium | P3 |

---

## BUG-01 — Payments over $100 are shown as failed in the UI, but the user is charged and the order is created

- **Source:** user report 1 ("Sometimes when I pay it says it failed, but I still got charged")
- **Type:** Integration / Logic
- **Severity:** Critical — real money is charged while the UI says it wasn't, and the cart is kept, so a retry charges the user **twice**.
- **Priority:** P1 — money loss, duplicate charges, support tickets and chargebacks; it affects every purchase over $100 (the highest-value ones).
- **Preconditions:** logged in as Ana; cart total > $100 (e.g. 1 × Ergonomic chair, $129.00).
- **Steps to reproduce:**
  1. Add the *Ergonomic chair* to the cart and go to checkout.
  2. Fill in name `Ana Garcia`, address `1234 Corrientes Ave`, card `4242424242424242`. Click **Pay**.
  3. After ~3 s the UI shows *"We couldn't process your payment. Please try again."* and the cart is still full.
  4. Open **My payments** / **My orders** (or `GET /api/payments`).
- **Expected result:** the order confirmation page is shown. If the UI says the payment failed, there must be no charge.
- **Actual result:** an approved payment of $129.00 and a new order exist. Clicking **Pay** again creates a second charge and a second order.
- **Evidence:** `POST /api/checkout` with total > $100 takes ~4.0 s (measured with curl) and returns `201`; the browser has already aborted the request at 3 s.
- **Automated test:** `tests/checkout.spec.ts` → `[BUG-01] a successful payment over $100 is not reported as failed in the UI`, `[BUG-01] if the UI says the payment failed, the user must not be charged`
- **Root cause in the code (optional):** `app/web/src/pages/Checkout.tsx` aborts the request with `PAYMENT_TIMEOUT_MS = 3000`, and any non-`ApiError` (including the abort) is shown as a payment failure. The server (`app/server/api.ts`, `/checkout`) waits 4000 ms when `total > 100` and creates payment + order anyway. Fix: a timeout longer than the processor's, or treat a timeout as "unknown / pending" and check the order status. Add an idempotency key on the backend so retries can't double charge.

## BUG-02 — Any logged-in user can read any other user's order (IDOR), including name and address

- **Source:** found by me
- **Type:** Security
- **Severity:** Critical — exposes personal data (full name, shipping address, purchases, amounts) of every customer. Order IDs are sequential, so they are trivial to enumerate.
- **Priority:** P1 — privacy breach / legal exposure (Argentina's Ley 25.326 on personal data).
- **Preconditions:** logged in as Ana. Order #3 belongs to Bruno (seed data).
- **Steps to reproduce:**
  1. Log in as `ana@shopnow.test`.
  2. Go to `/orders/3` (or `GET /api/orders/3`).
- **Expected result:** `404 Order not found` / error message in the UI.
- **Actual result:** `200` with Bruno's order: `"shipping":{"name":"Bruno Diaz","address":"742 Evergreen St, Rosario"}`, items and total. The UI renders it.
- **Evidence:** `curl -b ana-cookie http://localhost:4321/api/orders/3` → `200 {"id":3,"userId":2,...}`
- **Automated test:** `tests/orders.spec.ts` → `[BUG-02] a user cannot read another user's order through the API`, `[BUG-02] a user cannot open another user's order in the UI`
- **Root cause in the code (optional):** `app/server/api.ts`, `GET /orders/:id` looks the order up by `id` only and never compares `order.userId` with the logged-in user (the list endpoint does filter by user).

## BUG-03 — Checkout accepts negative, zero and fractional quantities (price manipulation and stock corruption)

- **Source:** found by me
- **Type:** Security / Logic / Data
- **Severity:** Critical — any user can pay less than the price (or a negative total) and add fake stock back.
- **Priority:** P1 — direct revenue loss, easy to exploit with one API call.
- **Preconditions:** logged in as Ana (API).
- **Steps to reproduce:**
  1. `POST /api/checkout` with `items: [{productId: 1, quantity: 1}, {productId: 3, quantity: -1}]` and valid shipping/card.
  2. `POST /api/checkout` with `items: [{productId: 8, quantity: 0.5}]`.
  3. `GET /api/products/3`.
- **Expected result:** `400 invalid data` for any quantity that isn't an integer ≥ 1.
- **Actual result:** `201`. Order 1 has total **-$6.00** ($8.35 − $14.35). Order 2: half an *Ergonomic chair* for $64.50. The T-shirt stock goes **up** from 40 to 41.
- **Evidence:** responses `{"total": -6, ...}` and `{"total": 64.5, ...}`.
- **Automated test:** `tests/checkout.spec.ts` → `[BUG-03] checkout rejects zero, negative or fractional quantities`, `[BUG-03] a negative quantity cannot lower the total or add stock back`
- **Root cause in the code (optional):** `app/server/api.ts`, `/checkout`: `const quantity = Number(item.quantity)` without validation; then `product.stock -= line.quantity`.

## BUG-04 — Stock is not enforced: you can buy more than the available stock

- **Source:** found by me
- **Type:** Logic / Data
- **Severity:** High — overselling: orders that can't be fulfilled, negative stock.
- **Priority:** P1 — explicit spec rule ("Users can't buy more than the available stock"), and the API documents a `409` that is never returned.
- **Preconditions:** fresh data. Bluetooth headphones stock = 3; Ergonomic chair stock = 2.
- **Steps to reproduce:**
  - **A (API):** logged in, `POST /api/checkout` with `{productId: 2, quantity: 10}`.
  - **B (catalog):** on `/`, click **Add** on *Ergonomic chair* 3 times, open the cart (nav link).
  - **C (detail):** on `/product/2` choose quantity 3, click **Add to cart** twice, open the cart.
- **Expected result:** A → `409 out of stock`, stock unchanged. B/C → the cart quantity never goes over the stock (2 and 3), with a message to the user.
- **Actual result:** A → `201` and stock becomes **-7**. B → 3 chairs in the cart. C → 6 headphones in the cart, and checkout accepts them.
- **Automated test:** `tests/checkout.spec.ts` → `[BUG-04] checkout returns 409 when the quantity exceeds the available stock`; `tests/cart-bugs.spec.ts` → `[BUG-04] the catalog quick-add cannot put more units than the stock in the cart`, `[BUG-04] adding twice from the detail page cannot exceed the stock`
- **Root cause in the code (optional):** `/checkout` in `app/server/api.ts` has no stock check. In `app/web/src/cart.tsx`, `mergeItem` adds `i.quantity + quantity` without capping at `product.stock` (only `updateQuantity` in the cart caps).

## BUG-05 — More than one coupon can be applied to a purchase

- **Source:** found by me
- **Type:** Logic / Security
- **Severity:** High — stacked discounts (10% + 15% = 25%, or the same coupon twice = 20%).
- **Priority:** P1 — breaks an explicit business rule and causes revenue loss.
- **Preconditions:** a product in the cart (e.g. Urban backpack $39.90).
- **Steps to reproduce:**
  - **A (UI):** in the cart apply `FLOCK10` → reload the page → apply `BIENVENIDA15`.
  - **B (API):** `POST /api/checkout` with `coupons: ["FLOCK10","BIENVENIDA15"]` or `["FLOCK10","FLOCK10"]`.
- **Expected result:** A → error "Only one coupon can be used per purchase." B → `400`.
- **Actual result:** A → both coupons are shown as applied and both discounts are added. B → `201`, discount $9.98 (25%) on $39.90, total $29.92.
- **Automated test:** `tests/cart-bugs.spec.ts` → `[BUG-05] a second coupon cannot be applied after reloading the cart`; `tests/checkout.spec.ts` → `[BUG-05] checkout API rejects more than one coupon per purchase`
- **Root cause in the code (optional):** `app/web/src/cart.tsx`: the "one coupon" check uses `couponAppliedRef = useRef(false)`, which is not restored from the persisted cart on reload (it should check `coupons.length > 0`). The backend loops over every code in `coupons` with no limit.

## BUG-06 — A lowercase coupon is accepted but the discount is 0%

- **Source:** user report 2 ("The discount code is accepted but the price doesn't change")
- **Type:** Logic
- **Severity:** High — the user believes they got a discount and pays full price; the spec says codes are case-insensitive.
- **Priority:** P2 — no money loss for the business, but a misleading price and a broken promotion (support tickets, trust). It's below P1 because it costs the customer the discount, not the company.
- **Preconditions:** Urban backpack ($39.90) in the cart.
- **Steps to reproduce:**
  1. In the cart, type `flock10` and click **Apply**.
- **Expected result:** "Coupon FLOCK10 applied (10%)", discount -$3.99, total $35.91.
- **Actual result:** "Coupon flock10 applied (0%)", discount -$0.00, total $39.90. At checkout the order is also created with discount 0.
- **Evidence:** `POST /api/coupons/validate {"code":"flock10"}` → `200 {"code":"flock10","percent":0}`.
- **Automated test:** `tests/cart-bugs.spec.ts` → `[BUG-06] a lowercase coupon code gives the same discount as uppercase`; `tests/checkout.spec.ts` → `[BUG-06] a lowercase coupon applies the same discount at checkout`
- **Root cause in the code (optional):** `findCoupon` in `app/server/api.ts` finds the key case-insensitively but then returns `COUPONS[typed] ?? 0` (lookup with the typed text, not with the found `key`).

## BUG-07 — Products added with the catalog "Add" button disappear from the cart on reload

- **Source:** user report 3 ("Some things disappear from my cart when I reload the page")
- **Type:** Logic / Data
- **Severity:** High — lost carts = lost sales; breaks "the cart persists even if the user closes the browser".
- **Priority:** P2 — no data or money exposure, but it hits the main purchase flow.
- **Preconditions:** empty cart.
- **Steps to reproduce:**
  1. On the catalog (`/`), click **Add** on *Basic T-shirt*. The message "Basic T-shirt was added to your cart." is shown.
  2. Reload the page (F5) and open the cart.
- **Expected result:** the T-shirt is in the cart.
- **Actual result:** the cart is empty. Products added from the **detail page** do persist, which explains "*some* things".
- **Automated test:** `tests/cart-bugs.spec.ts` → `[BUG-07] a product added from the catalog stays in the cart after reloading`
- **Root cause in the code (optional):** `app/web/src/pages/Catalog.tsx` calls `cart.setItems(...)` directly, which updates React state but skips `persist()`/localStorage. The detail page uses `cart.add()`, which does persist.

## BUG-08 — Line totals are truncated instead of rounded, so amounts are off by $0.01

- **Source:** found by me
- **Type:** Logic
- **Severity:** Medium — wrong amounts in cart, order and payment (1 cent each time).
- **Priority:** P2 — small amount, but it's a money calculation that is wrong and reaches the charge and the records (accounting/reconciliation).
- **Preconditions:** empty cart.
- **Steps to reproduce:**
  1. On `/product/1` (Ceramic mug, $8.35) choose quantity 3 → **Add to cart** → open the cart.
- **Expected result:** line total and total $25.05.
- **Actual result:** $25.04. The same happens with other prices (e.g. $14.35, $18.55, $24.55 × some quantities), and the order/payment are saved with the truncated amount.
- **Automated test:** `tests/cart-bugs.spec.ts` → `[BUG-08] line and cart totals are not truncated (3 × $8.35 = $25.05)`
- **Root cause in the code (optional):** `lineTotal` in `app/shared/money.ts` uses `Math.floor(price * quantity * 100) / 100`; `8.35 * 3 = 25.049999…` in floating point. Use rounding (or integer cents).

## BUG-09 — The order date is calculated in UTC, so it shows the wrong day for orders after 21:00 Argentina time

- **Source:** found by me
- **Type:** Logic / UI
- **Severity:** Medium — wrong date in the order history (customer support, returns, receipts).
- **Priority:** P3 — no money or data impact, but it contradicts the spec ("Dates and times are shown in Argentina time") for 3 hours every day.
- **Preconditions:** logged in as Ana. Seed order #2 was created at `2026-10-15T02:30:00Z` = 14 Oct 2026, 23:30 in Buenos Aires.
- **Steps to reproduce:**
  1. Open `/orders/2` and `/orders`.
- **Expected result:** `Date: 10/14/2026 · 23:30`.
- **Actual result:** `Date: 10/15/2026 · 23:30` — the time is in Argentina time but the date is UTC, so the combination is a moment that never existed.
- **Automated test:** `tests/orders.spec.ts` → `[BUG-09] the order date is shown in Argentina time`
- **Root cause in the code (optional):** `formatOrderDate` in `app/server/api.ts` formats the time with `timeZone: America/Argentina/Buenos_Aires` but takes the date from `iso.slice(0, 10)` (UTC).
- **Note:** the format MM/DD/YYYY vs. the local DD/MM/YYYY is a question for the PO (ANALYSIS.md), not reported as a bug.

## BUG-10 — Shipping details with accents or ñ are rejected with a misleading error

- **Source:** found by me
- **Type:** Logic / UI
- **Severity:** Medium — Argentine customers with names like "José Muñoz" or addresses like "Av. Córdoba 1234" can't complete the purchase.
- **Priority:** P3 if the PO confirms which characters are allowed (see assumption). The error message is wrong anyway.
- **Assumption:** I assume Spanish characters must be accepted (the store sells in Argentina). If the PO confirms that only ASCII is allowed, the remaining bug is the error message, which should say which characters are invalid.
- **Preconditions:** logged in, product in the cart.
- **Steps to reproduce:**
  1. At checkout enter name `José Muñoz`, address `Av. Córdoba 1234`, card `4242424242424242`, click **Pay**.
- **Expected result:** the order is created.
- **Actual result:** `400 "Please fill in the shipping details."` — the fields *are* filled in, so the message confuses the user.
- **Automated test:** `tests/checkout.spec.ts` → `[BUG-10] shipping details accept accented letters and ñ`
- **Root cause in the code (optional):** `SAFE_TEXT = /^[A-Za-z0-9 .,#/-]+$/` in `app/server/api.ts` (ASCII only), and it reuses the "fill in" message.

---

## Observations not reported as bugs (spec gaps / not verifiable here)

- **Confirmation email:** the success page says "We sent you a confirmation email", but there's no mail service locally — I can't verify it (assumption in ANALYSIS.md).
- **My payments** shows no date, and declined payments are not recorded. The spec doesn't say which fields it must show → PO question.
- **Card validation** is only "16 digits" (no Luhn/expiry/CVV) → PO question.
- **Stale stock in the cart:** the cart caps quantities using the stock saved when the product was added, not the current stock. Covered on the backend by BUG-04 (validation at checkout).
- The team's test `tests/cart.spec.ts` doesn't assert any amount (it only checks visibility), so it can't detect calculation bugs.
