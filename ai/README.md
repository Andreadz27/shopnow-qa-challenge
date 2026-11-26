# AI usage

## Tools and models

- **Claude (Anthropic, Claude Opus 5.5) as a coding agent** with a shell, file tools and a headless Chromium. I used it in a single session for the whole challenge: reading code and docs, running the app, calling the API with `curl`, writing and running the Playwright tests.
- **Playwright 1.48** (already in the repo) to run the tests.

## What I delegated to AI

- **First read of the repo:** summarizing `SPEC.md`, `docs/API.md` and the app code (`app/server`, `app/web`, `app/shared`) and making a list of suspicious code paths (hypotheses, not bugs yet).
- **Hypotheses → reproduction:** for each suspicion, a `curl` call against the running app that proves or disproves it (e.g. `GET /api/orders/3` as Ana, checkout with `quantity: -1`, `coupons: ["FLOCK10","BIENVENIDA15"]`, timing a checkout over $100).
- **First drafts** of the Playwright tests, `BUGS.md` and `ANALYSIS.md`, following the repo's rules (bug ID in the test name, `resetData` in `beforeEach`, `data-testid`, no `test.fail/skip`, no access to `app/` from the tests).
- **Mapping the user reports to root causes:** report 1 → 3 s client timeout vs. 4 s processor; report 2 → `COUPONS[typed]`; report 3 → `setItems` without `persist` in the catalog.

## What I verified and how

- **Every bug was reproduced against the running app** (UI or API) before it was written down — none comes only from reading the code. Example evidence: `/api/orders/3` as Ana → `200` with Bruno's address; checkout with `-1` → `total: -6` and stock 40 → 41; checkout of 10 headphones → `201` and stock `-7`; `coupons/validate flock10` → `percent: 0`; checkout over $100 measured at **4.0 s** vs. a 3 s UI timeout.
- **The tests fail for the right reason:** I read every failure message (expected vs. received) instead of just counting red tests. E.g. `"-$0.00"` vs `"-$3.99"`, `"$25.04"` vs `"$25.05"`, `"10/15/2026"` vs `"10/14/2026"`, `200` vs `404`.
- **The tests pass when the bugs are fixed:** I applied quick, temporary fixes in `app/` (coupon key, owner check, quantity/stock/coupon validation, rounding, date in AR time, accents, catalog `cart.add`, coupon flag restored from storage, longer payment timeout), ran the suite → **19/19 passed**, then reverted `app/` with `git checkout -- app/` and ran it again → **17 failed / 2 passed** (the 2 that pass are the team's tests). The fixes are not committed: the optional part was not the priority (see below).
- I checked the expected values by hand: 10% of $39.90 = $3.99 → $35.91; 3 × $8.35 = $25.05; 02:30 UTC − 3 h = 23:30 on the previous day.

## What I discarded or corrected from the output, and why

- **A wrong test written by the AI:** the second BUG-01 test waited for the "Pay" button to show "Pay" again. With the fix, a successful payment navigates away and the button no longer exists, so the test failed *on the fixed version*. I found it thanks to the "with fixes" run and changed it to wait for either the success message or the error.
- **A test that depended on another bug:** the stock test for catalog quick-add used `page.goto("/cart")` (a full reload). Because of BUG-07, the reload emptied the cart, so the test failed for the wrong reason ("element not found"). I changed it to in-app navigation (`nav-cart`) so each test detects only its own bug.
- **Candidates I downgraded to PO questions/observations instead of bugs:** no date in *My payments*, card validation without Luhn/expiry, stale stock stored in the cart, MM/DD/YYYY format, the confirmation email (not verifiable locally). The spec doesn't define them, so reporting them as bugs would be guessing.
- **BUG-10 (accents):** the AI proposed it as a plain bug; I wrote it as an assumption ("if the PO confirms ASCII only, the bug is just the message").
- **Environment:** `npm install` couldn't download Playwright's Chromium in my sandbox (network restriction). Instead of changing `playwright.config.ts` (forbidden by the rules), I ran it with `PLAYWRIGHT_BROWSERS_PATH` pointing to a local Chromium. Nothing about this is committed; in a normal machine or Codespace `npm install && npm test` works as-is.

## Evidence

Commands used to reproduce (app running on `localhost:4321`):

```bash
B=http://localhost:4321/api
curl -s -XPOST $B/test/reset
curl -s -c ana -XPOST $B/login -H 'content-type: application/json' -d '{"email":"ana@shopnow.test","password":"Ana12345"}'
curl -s -XPOST $B/coupons/validate -H 'content-type: application/json' -d '{"code":"flock10"}'   # {"code":"flock10","percent":0}
curl -s -b ana $B/orders/3                                                                       # Bruno's order (IDOR)
curl -s -b ana -XPOST $B/checkout -H 'content-type: application/json' \
  -d '{"items":[{"productId":1,"quantity":1},{"productId":3,"quantity":-1}],"shipping":{"name":"Ana Garcia","address":"1234 Corrientes Ave"},"card":{"number":"4242424242424242"}}'  # total -6
time curl -s -o /dev/null -b ana -XPOST $B/checkout -H 'content-type: application/json' \
  -d '{"items":[{"productId":8,"quantity":1}],"shipping":{"name":"Ana Garcia","address":"1234 Corrientes Ave"},"card":{"number":"4242424242424242"}}'  # 201 after ~4.0s
```

Test run against the current (buggy) app: `17 failed, 2 passed`. Against the temporarily fixed app: `19 passed`.
