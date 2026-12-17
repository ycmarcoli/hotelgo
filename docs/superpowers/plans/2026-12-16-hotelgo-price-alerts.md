# HotelGo Price-Drop Alerts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A website where users create hotel price watches (by form or natural-language AI search), plus a local background worker that checks prices via SerpApi Google Hotels within the free-plan quota and emails budget alerts, with Nomad (free) / Traveler ($10/mo) plans.

**Architecture:** One TypeScript repo. A Next.js app (website, sign-in, Stripe, AI search) and a Node worker (`npm run worker`) share `src/lib/*` (DB schema, SerpApi client, quota budget, alert rules, email). Hosted Postgres is shared by both; the worker runs on the owner's computer.

**Tech Stack:** Node 22 · TypeScript · Next.js (App Router, latest) · Drizzle ORM + postgres-js (prod) / PGlite (tests) · Vitest · Auth.js v5 (`next-auth@5`, `@auth/drizzle-adapter`, Resend provider) · Resend · Stripe · `@anthropic-ai/sdk` + `zod` · SerpApi over `fetch`.

**Spec:** `docs/superpowers/specs/2026-12-16-hotelgo-price-alerts-design.md`

## Global Constraints

- USD only; SerpApi requests always send `currency=USD`, `gl=us`, `hl=en`.
- One room per watch; no rooms field anywhere.
- Budget is per night. Every displayed price says whether it includes taxes & fees (driven by `LOWEST_INCLUDES_TAXES`, Task 2).
- Plan names exactly `nomad` ("Nomad", free) and `traveler` ("Traveler", $10/month).
- Limits: Nomad 1 active area watch, 0 hotel watches; Traveler 5 active area + 20 active hotel watches.
- Nomad free full alert: once per user, ever (`users.free_alert_used_at`).
- Re-alert only when price ≤ 95% of last alerted price for that watch+hotel.
- Check intervals: Traveler 12 h; Nomad before free alert 24 h; Nomad teaser-only 48 h.
- Quota: SerpApi free plan 250 searches/month; website reserve 10 searches/day; worker wakes hourly.
- AI model `claude-opus-5-5`, structured outputs via `output_config.format`, effort `low`.
- Every alert email has per-watch and global unsubscribe links.
- **All dependencies are installed in Task 1.** Later tasks must not add packages (parallel tasks would conflict on `package.json`); if one is truly needed, report it instead of adding it.
- **Parallel tasks run in separate git worktrees** and touch only the files listed in their task.

## Review Focus

1. **Worker restarted mid-run (laptop sleeps)** → re-running sends no duplicate alerts or emails. Test: Task 9 `runOnce twice sends one email`.
2. **SerpApi error, empty `properties`, or a property with no price** → no alert, no crash, counted as failure/skip. Tests: Task 2 `parse skips priceless properties`, `error body returns ok:false`; Task 9 `failed search leaves watch due`.
3. **Quota nearly gone (credits left ≤ reserve)** → worker makes zero searches that hour and logs it. Test: Task 3 `allowance is zero at or below reserve`.
4. **AI returns past dates, check-out before check-in, or missing days** → watch cannot be saved; user is asked. Tests: Task 1 `validateWatchFilter` cases; Task 10 `createWatch rejects filter with missing`.
5. **Traveler cancels with many watches** → only the newest area watch stays active; hotel watches paused; resumed on re-upgrade. Test: Task 8 `downgrade pauses excess`, `upgrade resumes future paused`.

---

## Execution waves (for parallel delegation)

| Wave | Tasks (parallel within a wave) | Depends on |
|---|---|---|
| 0 | 1 Foundation | — |
| 1 | 2 SerpApi client · 3 Quota budget · 4 Alert rules · 5 Email · 6 AI search · 7 Auth · 8 Billing | 1 |
| 2 | 9 Worker · 10 Watch creation UI · 11 Dashboard/account/upgrade · 13 SerpApi verification (needs owner's key) | 9: 2,3,4,5 · 10: 2,6,7 · 11: 5,7,8 · 13: 2 |
| 3 | 12 Integration & smoke test | all |

---

### Task 1: Foundation — repo, dependencies, DB schema, shared types, filter schema, plan limits

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `drizzle.config.ts`, `.env.example`, `.gitignore`, Next.js app skeleton (`src/app/layout.tsx`, `src/app/page.tsx` placeholder)
- Create: `src/lib/db/schema.ts`, `src/lib/db/client.ts`, `src/lib/db/test-db.ts`, `drizzle/` (generated migration)
- Create: `src/lib/types.ts`, `src/lib/filter/schema.ts`, `src/lib/plans.ts`
- Test: `tests/db/schema.test.ts`, `tests/filter/schema.test.ts`, `tests/plans.test.ts`

**Interfaces:**
- Produces:
  - `db` (postgres-js Drizzle instance from `DATABASE_URL`), type `Db` = Drizzle database type accepted by all lib functions (works for both postgres-js and PGlite).
  - `createTestDb(): Promise<Db>` — fresh PGlite in memory with migrations applied.
  - Tables (TS names): `users`, `accounts`, `sessions`, `verificationTokens` (Auth.js drizzle-adapter standard shapes), `hotels`, `hotelLookups`, `watches`, `priceChecks`, `alerts`, `alertState`, `serpapiCalls` — columns exactly as spec §14 plus: `users.emailAlertsEnabled boolean default true`, `users.timezone default 'UTC'`, `users.plan default 'nomad'`; `watches.hotelName text null`, `watches.status default 'active'`, `watches.lastCheckedAt null`; `alertState` PK (`watchId`,`propertyToken`); `priceChecks.source` null means "lowest overall".
  - `types.ts`: `Plan = "nomad" | "traveler"`, `WatchKind = "area" | "hotel"`, `WatchStatus = "active" | "ended" | "booked" | "paused"`, `HotelOffer`, `HotelSuggestion`, `AreaQuery`, `HotelQuery` (fields below).
  - `filter/schema.ts`: `AMENITIES` (readonly tuple), `WatchFilterSchema` (zod), `type WatchFilter`, `validateWatchFilter(f: WatchFilter, today: string): string[]` (empty array = valid).
  - `plans.ts`: `PLAN_LIMITS`, `canCreateWatch(plan: Plan, kind: WatchKind, active: { area: number; hotel: number }): { ok: true } | { ok: false; reason: "upgrade_required" | "limit_reached" }`.

```ts
// src/lib/types.ts — shapes other tasks rely on
export type HotelOffer = {
  propertyToken: string; name: string;
  hotelClass: number | null; guestRating: number | null; reviewCount: number | null;
  lat: number | null; lng: number | null; amenities: string[]; imageUrl: string | null;
  lowestPrice: number | null;            // rate_per_night.extracted_lowest
  lowestPriceBeforeTaxes: number | null; // rate_per_night.extracted_before_taxes_fees
  sources: { source: string; price: number | null; freeCancellation: boolean; link: string | null }[];
  bestSource: string | null; link: string | null;
};
export type HotelSuggestion = { propertyToken: string; name: string; location: string | null; thumbnail: string | null };
export type AreaQuery = { placeQuery: string; checkIn: string; checkOut: string; adults: number; childrenAges: number[];
  maxPricePerNight: number; minHotelClass: number | null; minGuestRating: number | null; amenities: string[]; freeCancellationOnly: boolean };
export type HotelQuery = { propertyToken: string; checkIn: string; checkOut: string; adults: number; childrenAges: number[] };
```

`WatchFilterSchema` mirrors spec §8 JSON keys exactly (`kind`, `place_query`, `check_in`, `check_out`, `adults`, `children_ages`, `max_price_per_night {amount, currency:"USD"}`, `min_hotel_class` (2|3|4|5|null), `min_guest_rating` (3.5|4|4.5|null), `amenities` (enum of `AMENITIES`), `free_cancellation_only`, `missing: string[]`, `unsupported: string[]`). **No numeric bounds or refinements in the zod schema** (it is also used as a Claude structured-output format); all bounds live in `validateWatchFilter`.

`AMENITIES = ["pool","free_wifi","free_breakfast","free_parking","air_conditioning","fitness_center","spa","beach_access","pet_friendly","kid_friendly","restaurant","bar","airport_shuttle","kitchen"]`.

- [ ] **Step 1: Init repo and install every dependency**

Run: `git init`, `npx create-next-app@latest . --ts --app --src-dir --eslint --no-tailwind --import-alias "@/*"` (accept defaults otherwise), then
`npm i drizzle-orm postgres @electric-sql/pglite next-auth@beta @auth/drizzle-adapter resend stripe @anthropic-ai/sdk zod` and
`npm i -D drizzle-kit vitest tsx @types/node`.
Add scripts: `"test": "vitest run"`, `"typecheck": "tsc --noEmit"`, `"worker": "tsx src/worker/index.ts"`, `"db:generate": "drizzle-kit generate"`, `"db:migrate": "drizzle-kit migrate"`.
`.env.example` keys: `DATABASE_URL, AUTH_SECRET, AUTH_RESEND_KEY, EMAIL_FROM, APP_URL, SERPAPI_API_KEY, ANTHROPIC_API_KEY, STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, STRIPE_PRICE_TRAVELER`.

- [ ] **Step 2: Write failing tests**

```ts
// tests/filter/schema.test.ts
const base: WatchFilter = { kind: "area", place_query: "Patong, Phuket, Thailand", check_in: "2027-01-20", check_out: "2027-01-22",
  adults: 2, children_ages: [], max_price_per_night: { amount: 150, currency: "USD" }, min_hotel_class: 4, min_guest_rating: null,
  amenities: ["pool"], free_cancellation_only: false, missing: [], unsupported: [] };
test("valid filter has no errors", () => expect(validateWatchFilter(base, "2026-12-16")).toEqual([]));
test("check_in in the past", () => expect(validateWatchFilter({ ...base, check_in: "2026-12-01" }, "2026-12-16")).toContain("check_in must be today or later"));
test("check_out not after check_in", () => expect(validateWatchFilter({ ...base, check_out: "2027-01-20" }, "2026-12-16")).toContain("check_out must be after check_in"));
test("stay over 30 nights", () => expect(validateWatchFilter({ ...base, check_out: "2027-02-25" }, "2026-12-16")).toContain("stay must be 30 nights or fewer"));
test("missing fields block save", () => expect(validateWatchFilter({ ...base, missing: ["check_in"] }, "2026-12-16")).toContain("missing: check_in"));
test("budget must be positive", () => expect(validateWatchFilter({ ...base, max_price_per_night: { amount: 0, currency: "USD" } }, "2026-12-16")).toContain("budget must be greater than 0"));
test("adults 1-6, children ages 1-17, at most 4 children", () => {
  expect(validateWatchFilter({ ...base, adults: 0 }, "2026-12-16")).toContain("adults must be 1-6");
  expect(validateWatchFilter({ ...base, children_ages: [0] }, "2026-12-16")).toContain("children ages must be 1-17");
});
test("area watch needs place_query", () => expect(validateWatchFilter({ ...base, place_query: " " }, "2026-12-16")).toContain("place is required"));
test("zod accepts the spec example", () => expect(WatchFilterSchema.parse(base)).toEqual(base));
```

```ts
// tests/plans.test.ts
test("nomad: one area, no hotels", () => {
  expect(canCreateWatch("nomad", "area", { area: 0, hotel: 0 })).toEqual({ ok: true });
  expect(canCreateWatch("nomad", "area", { area: 1, hotel: 0 })).toEqual({ ok: false, reason: "limit_reached" });
  expect(canCreateWatch("nomad", "hotel", { area: 0, hotel: 0 })).toEqual({ ok: false, reason: "upgrade_required" });
});
test("traveler: 5 area, 20 hotel", () => {
  expect(canCreateWatch("traveler", "area", { area: 5, hotel: 0 })).toEqual({ ok: false, reason: "limit_reached" });
  expect(canCreateWatch("traveler", "hotel", { area: 0, hotel: 19 })).toEqual({ ok: true });
});
```

```ts
// tests/db/schema.test.ts
test("new user defaults", async () => {
  const db = await createTestDb();
  const [u] = await db.insert(users).values({ email: "a@example.com" }).returning();
  expect(u.plan).toBe("nomad"); expect(u.timezone).toBe("UTC");
  expect(u.freeAlertUsedAt).toBeNull(); expect(u.emailAlertsEnabled).toBe(true);
});
test("alert_state is unique per watch+hotel", async () => { /* insert twice same (watchId, propertyToken) → second rejects */ });
```

- [ ] **Step 3: Run tests — expect FAIL (modules missing).** Run: `npm test`

- [ ] **Step 4: Implement** `types.ts`, `filter/schema.ts`, `plans.ts`, `db/schema.ts`, `db/client.ts`, `db/test-db.ts` (PGlite + `migrate` from `drizzle-orm/pglite/migrator` on `./drizzle`). Run `npm run db:generate` to create the migration.

- [ ] **Step 5: Run tests — expect PASS.** Run: `npm test && npm run typecheck`

- [ ] **Step 6: Commit** — `git add -A && git commit -m "feat: project foundation, schema, filter and plan rules"`

---

### Task 2: SerpApi client and response parsing

**Files:**
- Create: `src/lib/serpapi/client.ts`, `src/lib/serpapi/parse.ts`, `src/lib/serpapi/params.ts`, `src/lib/serpapi/config.ts`
- Create: `tests/fixtures/serpapi/area.json`, `hotel.json`, `autocomplete.json`, `error.json` (hand-written from SerpApi docs shapes; replaced by real ones in Task 13)
- Test: `tests/serpapi/parse.test.ts`, `tests/serpapi/params.test.ts`, `tests/serpapi/client.test.ts`

**Interfaces:**
- Consumes: `Db`, `serpapiCalls`, `HotelOffer`, `HotelSuggestion`, `AreaQuery`, `HotelQuery` (Task 1).
- Produces:
  - `type SerpResult<T> = { ok: true; data: T } | { ok: false; error: string }`
  - `interface SerpClient { searchArea(q: AreaQuery): Promise<SerpResult<HotelOffer[]>>; checkHotel(q: HotelQuery): Promise<SerpResult<HotelOffer | null>>; autocompleteHotel(text: string): Promise<SerpResult<HotelSuggestion[]>>; getAccount(): Promise<{ searchesLeft: number; resetAt: Date | null } | null>; }`
  - `createSerpClient(opts: { apiKey: string; db: Db; fetchImpl?: typeof fetch; sleep?: (ms: number) => Promise<void> }): SerpClient`
  - `config.ts`: `export const LOWEST_INCLUDES_TAXES = false;` (set by Task 13) and `AMENITY_IDS: Record<Amenity, number>` (IDs from SerpApi docs; amenities without an ID are omitted from requests).
  - `params.ts`: `areaParams(q: AreaQuery): Record<string,string>`, `hotelParams(q: HotelQuery): Record<string,string>`
  - `parse.ts`: `parseProperties(json: unknown): HotelOffer[]`, `parseProperty(json: unknown): HotelOffer | null`, `parseSuggestions(json: unknown): HotelSuggestion[]`

- [ ] **Step 1: Write failing tests**

```ts
// tests/serpapi/params.test.ts
test("area params", () => {
  const p = areaParams({ placeQuery: "Patong, Phuket", checkIn: "2027-01-20", checkOut: "2027-01-22", adults: 2, childrenAges: [5, 9],
    maxPricePerNight: 149.5, minHotelClass: 4, minGuestRating: 4, amenities: ["pool"], freeCancellationOnly: true });
  expect(p).toMatchObject({ engine: "google_hotels", q: "Patong, Phuket", check_in_date: "2027-01-20", check_out_date: "2027-01-22",
    adults: "2", children: "2", children_ages: "5,9", currency: "USD", gl: "us", hl: "en", sort_by: "3",
    max_price: "150", hotel_class: "4,5", rating: "8", free_cancellation: "true" });
  expect(p.amenities).toBe(String(AMENITY_IDS.pool));
});
test("rating mapping 3.5→7, 4→8, 4.5→9; omitted when null", () => { /* three asserts + null → no `rating` key */ });
test("hotel params use property_token and no q filters", () => {
  expect(hotelParams({ propertyToken: "TOKEN", checkIn: "2027-01-20", checkOut: "2027-01-22", adults: 2, childrenAges: [] }))
    .toMatchObject({ engine: "google_hotels", property_token: "TOKEN", children: "0", currency: "USD" });
});
```

```ts
// tests/serpapi/parse.test.ts
test("parses properties from area fixture", () => {
  const offers = parseProperties(areaFixture);
  expect(offers.length).toBeGreaterThan(0);
  expect(offers[0]).toMatchObject({ propertyToken: expect.any(String), name: expect.any(String), lowestPrice: expect.any(Number) });
});
test("parse skips priceless properties", () => {
  expect(parseProperties({ properties: [{ name: "X", property_token: "t" }] })).toEqual([]);
});
test("hotel class parsed from '4-star hotel' or extracted_hotel_class", () => { /* both shapes → 4 */ });
test("bestSource is the cheapest prices[] entry", () => { /* fixture with two sources → cheaper one */ });
test("empty or missing properties → []", () => expect(parseProperties({})).toEqual([]));
```

```ts
// tests/serpapi/client.test.ts  (fetchImpl mocked, createTestDb)
test("error body returns ok:false and logs failed call", async () => { /* fetch → error.json, 200 */
  // expect result { ok: false, error: <json.error> }; serpapiCalls row success=false
});
test("success logs one successful call with engine and params hash", async () => { /* ... */ });
test("retries network/5xx twice then fails; does not retry 4xx", async () => { /* fetch called 3 times for 503; once for 401 */ });
test("api_key never stored in serpapi_calls", async () => { /* paramsHash computed without api_key */ });
```

- [ ] **Step 2: Run — expect FAIL.** `npx vitest run tests/serpapi`

- [ ] **Step 3: Implement** the four modules. Base URL `https://serpapi.com/search.json`; autocomplete uses `engine=google_hotels_autocomplete&q=…`; `getAccount` calls `https://serpapi.com/account.json?api_key=…` (doesn't use a search), reading `total_searches_left` (fallback `plan_searches_left`) and returning `null` on any failure. Retry backoff 500 ms then 1500 ms via injected `sleep`. `paramsHash` = sha256 of sorted params without `api_key`. `hotel_class` = comma list of classes from `minHotelClass` to 5.

- [ ] **Step 4: Run — expect PASS.** `npx vitest run tests/serpapi && npm run typecheck`

- [ ] **Step 5: Commit** — `git commit -am "feat: SerpApi client, params and parsing"` (add new files first)

---

### Task 3: Quota budget

**Files:**
- Create: `src/lib/quota/budget.ts`
- Test: `tests/quota/budget.test.ts`

**Interfaces:**
- Consumes: `Db`, `serpapiCalls` (Task 1); `SerpClient.getAccount` (Task 2 — call through the interface; tests use a stub).
- Produces:
  - `FREE_PLAN_MONTHLY = 250`, `DAILY_RESERVE = 10`
  - `dailyAllowance(a: { creditsLeft: number; now: Date; resetAt: Date; reserve?: number }): number`
  - `hourlyBudget(a: { daily: number; usedToday: number; now: Date }): number`
  - `getQuotaState(db: Db, serp: Pick<SerpClient, "getAccount">, now: Date): Promise<{ creditsLeft: number; resetAt: Date; usedToday: number }>`

Rules: `daysLeft = max(1, ceil((resetAt − now) / 1 day))`; `dailyAllowance = max(0, floor((creditsLeft − reserve) / daysLeft))`; `hoursLeftToday` counts the current UTC hour; `hourlyBudget = max(0, ceil((daily − usedToday) / hoursLeftToday))`. Fallback when `getAccount` returns null: `creditsLeft = 250 − successful calls since 1st of month UTC`, `resetAt = 1st of next month UTC`. `usedToday` = successful calls since 00:00 UTC.

- [ ] **Step 1: Write failing tests**

```ts
test("spreads credits over remaining days", () =>
  expect(dailyAllowance({ creditsLeft: 160, now: new Date("2026-12-16T00:00Z"), resetAt: new Date("2027-01-01T00:00Z") })).toBe(9)); // (160-10)/16
test("allowance is zero at or below reserve", () =>
  expect(dailyAllowance({ creditsLeft: 10, now: new Date("2026-12-16T00:00Z"), resetAt: new Date("2027-01-01T00:00Z") })).toBe(0));
test("last day gets everything above reserve", () =>
  expect(dailyAllowance({ creditsLeft: 30, now: new Date("2026-12-31T20:00Z"), resetAt: new Date("2027-01-01T00:00Z") })).toBe(20));
test("hourly budget spreads remaining daily allowance", () =>
  expect(hourlyBudget({ daily: 8, usedToday: 2, now: new Date("2026-12-16T18:30Z") })).toBe(1)); // 6 left over 6 hours
test("hourly budget is zero when daily used up", () => expect(hourlyBudget({ daily: 8, usedToday: 8, now: new Date("2026-12-16T03:00Z") })).toBe(0));
test("getQuotaState falls back to local count when account is unavailable", async () => { /* 3 successful + 1 failed calls this month → creditsLeft 247, resetAt 2027-01-01 */ });
```

- [ ] **Step 2: Run — expect FAIL.** `npx vitest run tests/quota`
- [ ] **Step 3: Implement `budget.ts`.**
- [ ] **Step 4: Run — expect PASS.**
- [ ] **Step 5: Commit** — `feat: quota budget for SerpApi free plan`

---

### Task 4: Alert rules (pure)

**Files:**
- Create: `src/lib/alerts/rules.ts`
- Test: `tests/alerts/rules.test.ts`

**Interfaces:**
- Consumes: `HotelOffer`, `Plan` (Task 1).
- Produces:
  - `type WatchRules = { maxPricePerNight: number; minHotelClass: number | null; minGuestRating: number | null }`
  - `type NewAlert = { propertyToken: string; name: string; price: number; source: string | null; link: string | null; hotelClass: number | null; guestRating: number | null; freeCancellation: boolean }`
  - `evaluateOffers(rules: WatchRules, offers: HotelOffer[], lastAlerted: Map<string, number>): NewAlert[]`
  - `applyNomadGating(plan: Plan, freeAlertUsedAt: Date | null, alerts: NewAlert[]): { alerts: (NewAlert & { isTeaser: boolean })[]; consumesFreeAlert: boolean }`
  - `REALERT_FACTOR = 0.95`

- [ ] **Step 1: Write failing tests** (`a`, `b` below are two `NewAlert` fixtures with different `propertyToken`s)

```ts
const offer = (o: Partial<HotelOffer>): HotelOffer => ({ propertyToken: "t1", name: "Courtyard Patong", hotelClass: 4, guestRating: 4.6,
  reviewCount: 2242, lat: null, lng: null, amenities: [], imageUrl: null, lowestPrice: 138, lowestPriceBeforeTaxes: 120,
  sources: [{ source: "Agoda", price: 138, freeCancellation: true, link: null }], bestSource: "Agoda", link: null, ...o });
const rules = { maxPricePerNight: 150, minHotelClass: 4, minGuestRating: null };
test("first time under budget alerts", () => expect(evaluateOffers(rules, [offer({})], new Map())).toHaveLength(1));
test("at budget alerts, over budget does not", () => {
  expect(evaluateOffers(rules, [offer({ lowestPrice: 150 })], new Map())).toHaveLength(1);
  expect(evaluateOffers(rules, [offer({ lowestPrice: 151 })], new Map())).toHaveLength(0);
});
test("re-alert only at 5% below last alerted", () => {
  expect(evaluateOffers(rules, [offer({ lowestPrice: 132 })], new Map([["t1", 138]]))).toHaveLength(0); // 132 > 131.1
  expect(evaluateOffers(rules, [offer({ lowestPrice: 131 })], new Map([["t1", 138]]))).toHaveLength(1);
});
test("null price, null class with min class, low rating are excluded", () => {
  expect(evaluateOffers(rules, [offer({ lowestPrice: null })], new Map())).toHaveLength(0);
  expect(evaluateOffers(rules, [offer({ hotelClass: null })], new Map())).toHaveLength(0);
  expect(evaluateOffers({ ...rules, minGuestRating: 4.5 }, [offer({ guestRating: 4.4 })], new Map())).toHaveLength(0);
});
test("gating: traveler always full", () => expect(applyNomadGating("traveler", null, [a]).alerts[0].isTeaser).toBe(false));
test("gating: nomad first alert is full and consumes free alert", () =>
  expect(applyNomadGating("nomad", null, [a, b])).toEqual({ alerts: [{ ...a, isTeaser: false }, { ...b, isTeaser: false }], consumesFreeAlert: true }));
test("gating: nomad after free alert gets teasers", () =>
  expect(applyNomadGating("nomad", new Date(), [a]).alerts[0].isTeaser).toBe(true));
test("gating: no alerts never consumes free alert", () => expect(applyNomadGating("nomad", null, []).consumesFreeAlert).toBe(false));
```

- [ ] **Step 2: Run — expect FAIL.** `npx vitest run tests/alerts`
- [ ] **Step 3: Implement `rules.ts`.**
- [ ] **Step 4: Run — expect PASS.**
- [ ] **Step 5: Commit** — `feat: budget alert rules and Nomad gating`

---

### Task 5: Email rendering, alert channel, unsubscribe tokens

**Files:**
- Create: `src/lib/email/render.ts`, `src/lib/email/channel.ts`, `src/lib/email/unsubscribe.ts`
- Test: `tests/email/render.test.ts`, `tests/email/unsubscribe.test.ts`

**Interfaces:**
- Consumes: `LOWEST_INCLUDES_TAXES` (Task 2's `config.ts` — import the constant; if Task 2 isn't merged yet, the import path is fixed: `@/lib/serpapi/config`).
- Produces:
  - `type EmailAlert = { isTeaser: boolean; name: string; price: number; source: string | null; link: string | null; hotelClass: number | null; guestRating: number | null; freeCancellation: boolean }`
  - `type AlertGroup = { watchId: string; label: string; alerts: EmailAlert[] }`
  - `watchLabel(w: { kind: WatchKind; placeQuery: string | null; hotelName: string | null; checkIn: string; checkOut: string; maxPricePerNight: number }): string` → e.g. `"Patong, Phuket · Jan 20–22 · under $150"`
  - `renderAlertEmail(i: { appUrl: string; user: { id: string; email: string }; groups: AlertGroup[] }): { subject: string; html: string; text: string }`
  - `interface AlertChannel { send(user: { id: string; email: string }, groups: AlertGroup[]): Promise<void> }`
  - `createEmailChannel(o: { resendApiKey: string; from: string; appUrl: string }): AlertChannel`
  - `signUnsubscribeToken(p: { userId: string; watchId: string | null }, secret: string): string`, `verifyUnsubscribeToken(token: string, secret: string): { userId: string; watchId: string | null } | null` (HMAC-SHA256, base64url).

- [ ] **Step 1: Write failing tests**

```ts
test("full alert shows hotel, price label, source, link", () => {
  const { html, text, subject } = renderAlertEmail({ appUrl: "https://app.test", user, groups: [fullGroup] });
  expect(text).toContain("Courtyard Patong"); expect(text).toContain("$138");
  expect(text).toContain(LOWEST_INCLUDES_TAXES ? "per night, incl. taxes & fees" : "per night, before taxes & fees");
  expect(text).toContain("Agoda"); expect(text).toContain("Free cancellation");
  expect(subject).toBe("1 hotel dropped under your budget");
});
test("teaser hides names and prices and links to /upgrade", () => {
  const { text, html } = renderAlertEmail({ appUrl: "https://app.test", user, groups: [teaserGroupOf2] });
  expect(text).toContain("2 more hotels in Patong, Phuket dropped under $150. Upgrade to Traveler to see them.");
  expect(text).not.toContain("Courtyard"); expect(html).toContain("https://app.test/upgrade");
});
test("every email has global and per-watch unsubscribe links", () => { /* two /unsubscribe?token= links; tokens verify to {watchId:null} and {watchId} */ });
test("watchLabel formats dates and budget", () => expect(watchLabel({ kind: "area", placeQuery: "Patong, Phuket", hotelName: null,
  checkIn: "2027-01-20", checkOut: "2027-01-22", maxPricePerNight: 150 })).toBe("Patong, Phuket · Jan 20–22 · under $150"));
test("tampered unsubscribe token is rejected", () => { /* flip a char → null */ });
```

- [ ] **Step 2: Run — expect FAIL.** `npx vitest run tests/email`
- [ ] **Step 3: Implement.** HTML is simple inline-styled markup (design left to builder). Subject: `"{n} hotel(s) dropped under your budget"`; teaser-only email subject `"Prices dropped in {first group label place}"`.
- [ ] **Step 4: Run — expect PASS.**
- [ ] **Step 5: Commit** — `feat: alert email rendering, channel and unsubscribe tokens`

---

### Task 6: AI search (natural language → WatchFilter)

**Files:**
- Create: `src/lib/ai/parse-query.ts`, `src/lib/ai/prompt.ts`
- Test: `tests/ai/parse-query.test.ts`, `tests/ai/parse-query.live.test.ts` (skipped unless `ANTHROPIC_API_KEY` set)

**Interfaces:**
- Consumes: `WatchFilterSchema`, `WatchFilter`, `AMENITIES` (Task 1).
- Produces: `parseSearchQuery(text: string, ctx: { today: string; timezone: string }, client?: Anthropic): Promise<{ ok: true; filter: WatchFilter } | { ok: false; error: string }>`

Implementation pins: `client.messages.parse({ model: "claude-opus-5-5", max_tokens: 16000, system: SYSTEM_PROMPT, messages: [{ role: "user", content: \`Today is ${today} (${timezone}).\n\n${text}\` }], output_config: { format: zodOutputFormat(WatchFilterSchema), effort: "low" } })` with `zodOutputFormat` from `@anthropic-ai/sdk/helpers/zod`. Enable server-side refusal fallback (`betas: ["server-side-fallback-2026-07-01"], fallbacks: "default"` via `client.beta.messages.parse`) if the installed SDK's typings expose it on `parse`; otherwise use `client.messages.parse`. Either way: `stop_reason === "refusal"` or `parsed_output == null` → `{ ok: false }`. Keep today's date in the user message (not the system prompt) so the system prompt stays cacheable.

`SYSTEM_PROMPT` encodes spec §8 rules: output only names (never IDs); resolve relative dates against "Today"; dates the user didn't give → list field in `missing` (never guess days); "N star" → `min_hotel_class`; "highly rated" → `min_guest_rating: 4`; total budget → per night (÷ nights); amenities only from the allowed list, anything else → `unsupported`; rooms > 1 → `unsupported: ["multiple rooms"]`; a specific named hotel → `kind: "hotel"` with `place_query` = hotel name + city; adults unspecified → 2 (Google Hotels' default; the user sees it in the form); currency USD.

- [ ] **Step 1: Write failing tests (mocked client)**

```ts
const mockClient = (parsed: unknown, stop_reason = "end_turn") =>
  ({ messages: { parse: vi.fn().mockResolvedValue({ parsed_output: parsed, stop_reason }) },
     beta: { messages: { parse: vi.fn().mockResolvedValue({ parsed_output: parsed, stop_reason }) } } }) as any;
test("returns parsed filter", async () =>
  expect(await parseSearchQuery("Phuket...", { today: "2026-12-16", timezone: "America/Vancouver" }, mockClient(base))).toEqual({ ok: true, filter: base }));
test("refusal → ok:false", async () => expect((await parseSearchQuery("x", ctx, mockClient(null, "refusal"))).ok).toBe(false));
test("null parsed_output → ok:false", async () => expect((await parseSearchQuery("x", ctx, mockClient(null))).ok).toBe(false));
test("sends today and timezone in the user message and uses claude-opus-5-5", async () => { /* inspect mock call args */ });
```

Live test (skipped without key), asserting on real model output with `today: "2026-12-16"`:
- `"Patong Phuket Jan 20 to 22, 2 adults, 4 star, pool, under $150"` → `check_in "2027-01-20"`, `check_out "2027-01-22"`, `min_hotel_class 4`, `amenities ["pool"]`, `max_price_per_night.amount 150`, `missing []`.
- `"Phuket next month"` → `missing` contains `"check_in"` and `"check_out"`.
- `"Lisbon March 3-6 under $600 total"` → amount `200`.
- `"Amari Phuket Jan 20-22"` → `kind "hotel"`.
- `"Tokyo Feb 1-3 near the night market, 2 rooms"` → `unsupported` non-empty.

- [ ] **Step 2: Run — expect FAIL.** `npx vitest run tests/ai`
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run — expect PASS** (mocked). Run live once if the owner provides `ANTHROPIC_API_KEY`: `ANTHROPIC_API_KEY=… npx vitest run tests/ai/parse-query.live.test.ts`
- [ ] **Step 5: Commit** — `feat: AI search query parsing`

---

### Task 7: Auth (email magic link) and session helper

**Files:**
- Create: `src/auth.ts`, `src/app/api/auth/[...nextauth]/route.ts`, `src/app/signin/page.tsx`, `src/lib/session.ts`
- Test: `tests/auth/session.test.ts`

**Interfaces:**
- Consumes: `db`, `users`, `accounts`, `sessions`, `verificationTokens` (Task 1).
- Produces:
  - `src/auth.ts`: `export const { handlers, auth, signIn, signOut }` (Auth.js v5, `DrizzleAdapter(db, {usersTable: users, ...})`, Resend provider with `AUTH_RESEND_KEY`, `from: EMAIL_FROM`, database sessions).
  - `src/lib/session.ts`: `requireUser(): Promise<UserRow>` (redirects to `/signin` when signed out), `getUserById(db: Db, id: string): Promise<UserRow | null>`, type `UserRow = typeof users.$inferSelect`.

- [ ] **Step 1: Write failing test** — `getUserById` returns the row with `plan: "nomad"` for a user inserted through the adapter's `createUser` (use `DrizzleAdapter(testDb, …).createUser!({ email, emailVerified: null })`).
- [ ] **Step 2: Run — expect FAIL.** `npx vitest run tests/auth`
- [ ] **Step 3: Implement** the files. Sign-in page: one email field + "Email me a sign-in link"; after submit, "Check your email."
- [ ] **Step 4: Run — expect PASS**, then `npm run typecheck && npm run build`.
- [ ] **Step 5: Commit** — `feat: email magic-link sign-in`

---

### Task 8: Billing (Stripe) and plan changes

**Files:**
- Create: `src/lib/billing/stripe.ts`, `src/lib/billing/subscription.ts`, `src/app/api/stripe/webhook/route.ts`
- Test: `tests/billing/subscription.test.ts`

**Interfaces:**
- Consumes: `Db`, `users`, `watches`, `UserRow` (Task 1/7 type is `typeof users.$inferSelect`; import from schema, not session, to avoid a dependency on Task 7).
- Produces:
  - `createCheckoutUrl(db: Db, user: { id: string; email: string; stripeCustomerId: string | null }): Promise<string>` (creates Stripe customer if missing and stores it; subscription mode with `STRIPE_PRICE_TRAVELER`; success `${APP_URL}/dashboard?upgraded=1`, cancel `${APP_URL}/upgrade`)
  - `createPortalUrl(user: { stripeCustomerId: string }): Promise<string>`
  - `applySubscriptionChange(db: Db, a: { stripeCustomerId: string; status: string }, today: string): Promise<void>` — `active|trialing|past_due` → `traveler` + `resumePausedWatches`; `canceled|unpaid|incomplete_expired` → `nomad` + `pauseExcessWatches`. Stores `subscriptionStatus`.
  - `pauseExcessWatches(db: Db, userId: string): Promise<void>` — pause all active hotel watches; keep only the newest active area watch.
  - `resumePausedWatches(db: Db, userId: string, today: string): Promise<void>` — paused watches with `checkIn >= today` → active.
  - Webhook route: verifies signature with `STRIPE_WEBHOOK_SECRET`; handles `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted` by calling `applySubscriptionChange`.

- [ ] **Step 1: Write failing tests** (test DB)

```ts
test("active subscription upgrades to traveler", async () => { /* user with stripeCustomerId "cus_1" → plan traveler, subscriptionStatus "active" */ });
test("downgrade pauses excess", async () => {
  // traveler with 3 active area (created t1<t2<t3) + 2 active hotel watches → canceled
  // expect plan nomad; only newest area watch active; others "paused"
});
test("upgrade resumes future paused", async () => { /* paused watch checkIn 2027-01-20 → active; paused 2026-12-01 stays paused */ });
test("unknown customer is ignored without throwing", async () => { /* no user with cus_x → resolves */ });
```

- [ ] **Step 2: Run — expect FAIL.** `npx vitest run tests/billing`
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run — expect PASS**, then `npm run typecheck`.
- [ ] **Step 5: Commit** — `feat: Stripe billing and plan changes`

---

### Task 9: Worker — scheduling, checks, alerts, email dispatch

**Files:**
- Create: `src/worker/schedule.ts`, `src/worker/run.ts`, `src/worker/index.ts`
- Test: `tests/worker/schedule.test.ts`, `tests/worker/run.test.ts`

**Interfaces:**
- Consumes: Task 1 tables/types; `SerpClient` (Task 2); `getQuotaState`, `dailyAllowance`, `hourlyBudget` (Task 3); `evaluateOffers`, `applyNomadGating` (Task 4); `AlertChannel`, `watchLabel`, `AlertGroup` (Task 5).
- Produces:
  - `INTERVAL_HOURS = { traveler: 12, nomadBeforeFree: 24, nomadTeaser: 48 }`
  - `endExpiredWatches(db: Db, today: string): Promise<number>` — active watches with `checkIn <= today` → `ended`.
  - `selectDueChecks(db: Db, now: Date): Promise<{ watchId: string; userId: string; priority: 1 | 2 | 3 }[]>` — active watches whose `lastCheckedAt` is null or older than the interval for their user; ordered by priority (1 Traveler, 2 Nomad before free alert, 3 Nomad teaser-only), then `lastCheckedAt` nulls first, oldest first.
  - `runOnce(deps: { db: Db; serp: SerpClient; channel: AlertChannel; now: Date; log?: (msg: string, data?: object) => void }): Promise<RunReport>`
  - `type RunReport = { searchesUsed: number; failures: number; creditsLeft: number; alertsCreated: number; emailsSent: number; overdueTraveler: number }`

`runOnce` order (all decisions persisted before any email so a restart can't duplicate):
1. `endExpiredWatches`.
2. Resend pending: alerts with `emailedAt` null from earlier runs → email per user → set `emailedAt`.
3. Budget = `hourlyBudget(dailyAllowance(getQuotaState(...)))`. If 0 → log "quota: no searches this hour" and skip to step 7.
4. Take due checks up to budget, **grouping identical requests** (same params) so each is searched once; budget counts unique requests.
5. For each request: call `searchArea` / `checkHotel`. On failure: count failure, leave `lastCheckedAt` unchanged (watch stays due). On success: upsert `hotels`, insert one `priceChecks` row per offer (lowest) and per source, set `lastCheckedAt = now`.
6. Per user, in one transaction: evaluate each checked watch (`evaluateOffers` with `alertState`), apply `applyNomadGating` to the user's combined new alerts, insert `alerts`, upsert `alertState` with alerted prices, set `users.freeAlertUsedAt` if consumed. Then, if `emailAlertsEnabled`, send one email (groups by watch, `watchLabel`) and set `emailedAt`; if disabled, set `emailedAt` without sending.
7. `overdueTraveler` = active Traveler watches with `lastCheckedAt` older than 36 h (or null and created > 36 h ago); if > 0 log warning "Traveler watches overdue — consider a paid SerpApi plan".

`index.ts`: loads env, builds deps (`createSerpClient`, `createEmailChannel`), runs `runOnce` immediately and then at the top of every hour; `--once` flag runs a single pass and exits; logs each `RunReport` as JSON; catches and logs errors without exiting.

- [ ] **Step 1: Write failing tests** (test DB, stub `SerpClient` and recording `AlertChannel`, fixed `now`)

```ts
test("priority order: traveler, nomad before free, nomad teaser", async () => { /* 3 users → priorities [1,2,3] */ });
test("interval respected", async () => { /* traveler checked 11h ago not due; 13h ago due; nomad-teaser 47h not due */ });
test("expired watches end", async () => { /* checkIn today → ended, not selected */ });
test("identical requests searched once", async () => { /* two travelers, same area params → stub called once, both watches alerted */ });
test("budget caps searches", async () => { /* quota stub gives hourly budget 1; 3 due → 1 search, 2 still due */ });
test("nomad first run: full email, free alert consumed; second drop: teaser", async () => { /* ... */ });
test("runOnce twice sends one email", async () => { /* same stub prices both runs → channel.send called once total */ });
test("failed search leaves watch due", async () => { /* stub ok:false → lastCheckedAt null, failures 1, no alert */ });
test("emails disabled: alerts recorded, nothing sent", async () => { /* ... */ });
test("pending unsent alerts are sent first on next run", async () => { /* alert row with emailedAt null → sent */ });
```

- [ ] **Step 2: Run — expect FAIL.** `npx vitest run tests/worker`
- [ ] **Step 3: Implement** `schedule.ts`, `run.ts`, `index.ts`.
- [ ] **Step 4: Run — expect PASS**, then `npm test && npm run typecheck`.
- [ ] **Step 5: Commit** — `feat: price-check worker with quota budget and alerts`

---

### Task 10: Watch creation — search box, AI prefill, form, hotel picker

**Files:**
- Create: `src/lib/watches/create.ts`, `src/lib/hotels/lookup.ts`, `src/app/page.tsx` (replace placeholder), `src/app/watches/new/page.tsx`, `src/app/watches/new/WatchForm.tsx`, `src/app/watches/new/HotelPicker.tsx`, `src/app/watches/actions.ts`
- Test: `tests/watches/create.test.ts`, `tests/hotels/lookup.test.ts`

**Interfaces:**
- Consumes: `WatchFilter`, `validateWatchFilter`, `canCreateWatch` (Task 1); `SerpClient.autocompleteHotel` (Task 2); `parseSearchQuery` (Task 6); `requireUser` (Task 7).
- Produces:
  - `createWatch(db: Db, user: { id: string; plan: Plan }, filter: WatchFilter, opts: { propertyToken?: string; hotelName?: string; createdVia: "form" | "ai" }, today: string): Promise<{ ok: true; watchId: string } | { ok: false; errors: string[]; reason?: "upgrade_required" | "limit_reached" }>` — validates, enforces plan limits on active watches, requires `propertyToken` for hotel watches, inserts.
  - `lookupHotel(db: Db, serp: Pick<SerpClient, "autocompleteHotel">, text: string): Promise<SerpResult<HotelSuggestion[]>>` — cache key = trimmed lowercase text in `hotelLookups`; cache hit makes no search.
  - Server actions: `parseQueryAction(text: string, timezone: string)` (also sets `users.timezone` if still `UTC`), `createWatchAction(filter, opts)`, `lookupHotelAction(text)`.

UI: home page = one text box "Where and when are you going?" + "Fill in manually" link. Submitting runs `parseQueryAction`, then shows `WatchForm` pre-filled; fields in `missing` are highlighted and must be filled; `unsupported` items shown as "We can't filter on: …"; price label per `LOWEST_INCLUDES_TAXES`. Hotel watches go through `HotelPicker` (one lookup on submit — no type-ahead). `upgrade_required` → link to `/upgrade`.

- [ ] **Step 1: Write failing tests**

```ts
test("createWatch inserts valid area watch", async () => { /* ok:true; row kind area, status active, createdVia ai */ });
test("createWatch rejects filter with missing", async () => { /* missing ["check_in"] → ok:false, errors contain "missing: check_in" */ });
test("nomad hotel watch → upgrade_required", async () => { /* ... */ });
test("nomad second active area watch → limit_reached; ended watch doesn't count", async () => { /* ... */ });
test("hotel watch requires propertyToken", async () => { /* ok:false "hotel must be selected" */ });
test("lookupHotel caches by normalized text", async () => { /* "Amari Phuket " then "amari phuket" → autocomplete called once */ });
test("lookupHotel failure is not cached", async () => { /* ok:false then retry calls again */ });
```

- [ ] **Step 2: Run — expect FAIL.** `npx vitest run tests/watches tests/hotels`
- [ ] **Step 3: Implement** lib functions, actions, pages.
- [ ] **Step 4: Run — expect PASS**, then `npm run typecheck && npm run build`.
- [ ] **Step 5: Commit** — `feat: watch creation with AI search and hotel picker`

---

### Task 11: Dashboard, upgrade, account, unsubscribe

**Files:**
- Create: `src/lib/dashboard/queries.ts`, `src/lib/watches/manage.ts`, `src/app/dashboard/page.tsx`, `src/app/dashboard/actions.ts`, `src/app/upgrade/page.tsx`, `src/app/account/page.tsx`, `src/app/unsubscribe/route.ts`
- Test: `tests/dashboard/queries.test.ts`, `tests/watches/manage.test.ts`

**Interfaces:**
- Consumes: Task 1 tables; `canCreateWatch`; `verifyUnsubscribeToken` (Task 5); `requireUser` (Task 7); `createCheckoutUrl`, `createPortalUrl` (Task 8).
- Produces:
  - `getDashboard(db: Db, userId: string): Promise<{ plan: Plan; watches: { id: string; label: string; status: WatchStatus; lastCheckedAt: Date | null; latestLowestPrice: number | null; alerts: { id: string; createdAt: Date; hidden: boolean; name: string | null; price: number | null; source: string | null; link: string | null; propertyToken: string | null }[] }[] }>` — `hidden = isTeaser && plan === "nomad"`; hidden alerts have null name/price/source/link/propertyToken.
  - `markBooked(db, userId, watchId)`, `deleteWatch(db, userId, watchId)` — only the owner's watch.
  - `watchThisHotel(db: Db, user: { id: string; plan: Plan }, alertId: string): Promise<{ ok: true; watchId: string } | { ok: false; reason: "upgrade_required" | "limit_reached" | "not_found" }>` — copies dates/guests/budget from the alert's watch into a new hotel watch with the alert's `propertyToken`.
  - `applyUnsubscribe(db: Db, p: { userId: string; watchId: string | null }): Promise<void>` — watch → `paused`; global → `emailAlertsEnabled = false`.

Pages: dashboard lists watches with status, "Last checked", latest price, alerts (hidden ones blurred with "Upgrade to see"), buttons "Mark booked", "Delete", and "Watch this hotel" on full alerts. `/upgrade`: Nomad vs Traveler comparison (Nomad: 1 area watch, first alert in full; Traveler $10/month: 5 areas, 20 hotels, every alert) → `createCheckoutUrl`. `/account`: email, plan, "Manage billing" (`createPortalUrl`), email alerts on/off, timezone. `/unsubscribe?token=` → verify → `applyUnsubscribe` → confirmation page.

- [ ] **Step 1: Write failing tests**

```ts
test("nomad sees teaser alerts hidden", async () => { /* teaser alert → hidden true, name null */ });
test("traveler sees former teasers in full after upgrade", async () => { /* same data, plan traveler → hidden false, name set */ });
test("latestLowestPrice is the newest lowest-overall price check", async () => { /* ... */ });
test("watchThisHotel: nomad → upgrade_required; traveler → new hotel watch with copied dates", async () => { /* ... */ });
test("cannot manage another user's watch", async () => { /* markBooked with other userId → no change */ });
test("unsubscribe per watch pauses it; global disables emails", async () => { /* ... */ });
```

- [ ] **Step 2: Run — expect FAIL.** `npx vitest run tests/dashboard tests/watches/manage.test.ts`
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run — expect PASS**, then `npm run typecheck && npm run build`.
- [ ] **Step 5: Commit** — `feat: dashboard, upgrade, account and unsubscribe`

---

### Task 13: SerpApi verification with a real key (owner-gated)

Needs the owner's free `SERPAPI_API_KEY`. Uses **4 searches** of the 250 (plus one free account call). Can run any time after Task 2.

**Files:**
- Create: `scripts/verify-serpapi.ts`
- Modify: `tests/fixtures/serpapi/*.json` (replace with real, trimmed responses), `src/lib/serpapi/config.ts`, `src/lib/serpapi/parse.ts` (only if real shapes differ), `docs/superpowers/specs/2026-12-16-hotelgo-price-alerts-design.md` §4 (record answers)

- [ ] **Step 1:** Write `scripts/verify-serpapi.ts`: account call; area search ("Patong, Phuket, Thailand", 2027-01-20→22, 2 adults, `sort_by=3`, `max_price=200`); hotel check by the first result's `property_token`; autocomplete "Amari Phuket"; one more area search with identical params (should be cached / not counted). Save raw JSON to `tests/fixtures/serpapi/`.
- [ ] **Step 2:** Run `npx tsx scripts/verify-serpapi.ts`. Expected: four JSON files written, account shows searches left decreased by 3 (the repeat was cached).
- [ ] **Step 3:** Answer spec §4 questions from the files: (1) `extracted_lowest` vs `extracted_before_taxes_fees` — compare with `total_rate` and Google Hotels in a browser; set `LOWEST_INCLUDES_TAXES`. (2) per-source links in `prices[]` — if absent, use the property `link` or `search_metadata.google_hotels_url`; update `parse.ts`. (3) `max_price` applies to which price. (4) Rerun the hotel check a day later for token stability (note result). (5) account fields used for credits left.
- [ ] **Step 4:** `npm test` — parsers pass against real fixtures; fix parse if needed.
- [ ] **Step 5: Commit** — `chore: verify SerpApi responses with real fixtures`

---

### Task 12: Integration and smoke test

**Files:**
- Create: `README.md` (setup, env vars, running web + worker, Stripe CLI webhook forwarding)
- Modify: only to fix integration issues found here.

- [ ] **Step 1:** `npm test && npm run typecheck && npm run build` — all pass.
- [ ] **Step 2:** Set up services: Neon database → `DATABASE_URL`, `npm run db:migrate`; Resend domain/key; Stripe test mode product "Traveler" $10/month → `STRIPE_PRICE_TRAVELER`; `stripe listen --forward-to localhost:3000/api/stripe/webhook`.
- [ ] **Step 3:** `npm run dev` → sign in by email link → AI search "Patong Phuket Jan 20 to 22, 2 adults, under $200" → confirm form → save. Expected: watch on dashboard, status active.
- [ ] **Step 4:** `npm run worker -- --once`. Expected: RunReport with `searchesUsed: 1`, alert email received in full; dashboard shows alert; `free_alert_used_at` set.
- [ ] **Step 5:** Upgrade with Stripe test card `4242 4242 4242 4242` → plan Traveler → "Watch this hotel" works. Cancel in portal → plan Nomad, excess watches paused.
- [ ] **Step 6:** Unsubscribe link from the email → watch paused.
- [ ] **Step 7: Commit** — `docs: README and integration fixes`
