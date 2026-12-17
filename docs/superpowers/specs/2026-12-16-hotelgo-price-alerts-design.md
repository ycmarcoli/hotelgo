# HotelGo — Hotel Price-Drop Alerts: Design

Date: 2026-12-16
Status: Draft, awaiting approval

## 1. Intent

Big sites (Google Hotels, Trivago, Kayak) already show "best hotel prices," so price comparison alone is not a product. HotelGo instead **watches hotel prices for a trip the user is planning and emails them when prices drop**. The user hasn't booked yet; HotelGo tells them when to book.

The pitch: the Traveler plan costs $10/month, and one good alert can save more than that ("pay $10, save $20").

## 2. Users and plans

- **Nomad (free):**
  - One **active area watch** at a time, e.g. "Patong, Jan 20–22, 2 adults, under $150/night."
  - Gets the **first alert email in full**: every hotel that matched in that email, with price, booking site and link.
  - After that, watches keep running, but later alerts are **teasers**: "2 more hotels in Patong dropped under $150. Upgrade to Traveler to see them." Reason: we can't tell whether the user actually took the trip, so free value is capped at one alert.
  - The free full alert is **once per user, ever** (tracked on the user, not the watch). Deleting and recreating a watch, starting a new trip, or downgrading from Traveler does not grant another. *My call, following the reason above.*
  - Cannot create hotel watches.
- **Traveler ($10/month, the only paid plan):**
  - Area watches **and** specific **hotel watches**, e.g. "Amari Phuket, Jan 20–22."
  - Every alert in full.
  - Limits: *my call — 5 active area watches + 20 active hotel watches.* Each watch costs one SerpApi search per check, so limits keep cost predictable.

## 3. Goals, non-goals, anti-goals

**Goals (v1)**
- Create a watch by **manual form** or **natural-language AI search**. Both produce the same JSON filter.
- Scheduled background checks of prices for every active watch.
- **Budget alerts** by email: a hotel matching the filter drops under the user's max price per night.
- Email-link sign-in, Stripe subscription for Traveler, Nomad trial logic.
- Stay inside the **SerpApi free plan (250 searches/month)** until usage requires upgrading.

**Later (designed for, not built in v1)**
- **Below-usual deal alerts** ("25% below its usual price for your dates"), once ≥14 days of price history exists per hotel. v1 must store full price history to enable this.
- **WhatsApp** as a second alert channel (and natural fit for AI search via chat).
- Moving the worker to a host (Railway/Render).
- Paid SerpApi plan and more frequent checks.

**Non-goals (v1)**
- Booking or payments for hotels (we link out; we are not the merchant).
- Post-booking rebooking alerts.
- Flexible-date search ("cheapest weekend in March").
- Mobile app, multiple currencies (USD only), multi-room stays (§7).

**Anti-goals: what would make this a failure even if it works**
- Alerting for a price the user can't actually get, e.g. wrong dates from a misread AI query. The user must always see and confirm the filter before a watch is saved.
- Spamming: repeated emails for a hotel bouncing around the budget line.
- Silently ignoring part of a user's request. Anything we can't filter on must be shown to the user.
- Misleading prices: every price says whether it includes taxes & fees.
- Burning through the SerpApi quota early in the month so checks stop for everyone.

## 4. Price source: SerpApi Google Hotels

**Why SerpApi (decided 2026-12-16).** Xotelo (free, TripAdvisor-based) was tested live and rejected as the main source: it's a one-person project with no terms, needs ~40 calls to check one area, has no place search without paid RapidAPI, no hotel class, no amenities and no taxes/fees. SerpApi returns Google Hotels results and fixes all of those.

**Endpoints used** (`https://serpapi.com/search`, `api_key` required):

| Use | Engine & key params | Cost |
|---|---|---|
| **Area check** | `engine=google_hotels`, `q=<place text>`, `check_in_date`, `check_out_date`, `adults`, `children`, `children_ages`, `currency=USD`, `gl=us`, `hl=en`, `sort_by=3` (lowest price), `max_price`, optional `hotel_class`, `rating`, `amenities`, `free_cancellation` | 1 search, ~20 hotels with prices |
| **Hotel check** | `engine=google_hotels`, `property_token=<token>`, dates, guests, currency | 1 search |
| **Find a hotel** (for hotel watches) | `engine=google_hotels_autocomplete`, `q=<hotel name + city>` → suggestions with `property_token` | 1 search |

**Response fields used** (per property): `name`, `property_token`, `gps_coordinates`, `hotel_class`, `overall_rating`, `reviews`, `amenities`, `rate_per_night` (`extracted_lowest`, `extracted_before_taxes_fees`), `total_rate`, `prices[]` (`source`, `rate_per_night`, `free_cancellation`), `images`.

**Quota rules**
- Free plan: **250 successful searches/month, 50/hour.** Paid: Starter $25 / 1,000; Developer $75 / 5,000; Production $150 / 15,000 (includes Legal Shield); Big Data $275 / 30,000.
- **Cached results are free:** an identical request (all parameters equal) within 1 hour is served from SerpApi's cache. Failed and errored searches don't count.

**To verify with a real API key before building on it** (docs samples are truncated):
1. Whether `extracted_lowest` includes taxes & fees (and `extracted_before_taxes_fees` excludes them).
2. Whether `prices[]` entries have per-site booking links; otherwise which link to use (§12).
3. Whether `max_price` filters on the before-tax or the total price.
4. Whether `property_token` stays the same over weeks (we store it on hotel watches).
5. That the free plan's usage can be read from SerpApi's account endpoint without using a search.

### Live sample on 2026-12-16

Four requests used Patong on Jan 20–22, 2027, two adults, a $200 ceiling, the first property's token, “Amari Phuket” autocomplete and a repeat of the original area search. Trimmed fixtures are in `tests/fixtures/serpapi`. URLs retain only their origin.

- The area response had 18 priced properties. The first showed $15 before taxes and $16 after taxes per night, $29 and $32 respectively for the stay. The lowest field matched the after-tax rate. Prefer the explicit after-tax value. This sample did not establish which price the provider uses for the ceiling. Recheck every price locally against the inclusive budget.
- The same token worked immediately for hotel details, including a Booking.com rate with a Google-hosted link. The area result lacked that source breakdown. Token stability across days and a comparison against the live booking page remain unverified.
- Autocomplete returned only generic text for this query. Only suggestions with a property token can be selected. The picker asks for a more specific query when there are none.
- Account calls returned remaining credits and a renewal date. The immediate counter moved from 249 to 248 across all four requests. The repeat matched the area result, but the observed counter cannot establish individual charges or cache behavior.

## 5. Approaches considered

**Architecture**
1. One Next.js app on Vercel with Vercel's scheduler. One deploy, but scheduled functions have time limits; checker logic gets split across runs.
2. **Next.js website + separate background worker, same codebase and database.** ← **Chosen.** The worker has no time limit, paces and retries calls, and the website stays fast. **The worker runs on the owner's computer for now** and can move to Railway/Render later with no code change.
3. Supabase-based (auth, DB, scheduled functions). Least auth code, but scheduled-function limits, harder debugging, more lock-in.

**Price data**
- A. **SerpApi Google Hotels.** ← **Chosen.** Best data and filters, established company; costs per search, scrapes Google (Legal Shield only from the $150 plan).
- B. Xotelo. Free but fragile, many gaps (see §4).
- C. Prototype on Xotelo, switch later. Rejected: two incompatible sets of hotel IDs make the switch real work.

## 6. Architecture

```
            ┌───────────────── Website (Next.js, Vercel) ─────────────────┐
 User ───▶  │ sign-in (email link) · AI search · watch form · dashboard  │
            │ Stripe Checkout + webhooks · upgrade page                   │
            └──────────────┬───────────────────────────┬──────────────────┘
                           │                           │ Claude API (AI search)
                           ▼                           │ SerpApi autocomplete (hotel picker)
                 Hosted Postgres (e.g. Neon)
                           ▲
            ┌──────────────┴─────────── Worker (Node, local machine) ─────┐
            │ on schedule, within quota budget: SerpApi checks            │
            │ → store price history → evaluate alerts → email (Resend)    │
            └─────────────────────────────────────────────────────────────┘
```

Single TypeScript repo with three parts: the Next.js app, the worker (`npm run worker`), and shared code (DB schema, SerpApi client, quota budget, alert rules, filter schema). Both use the shared code so rules never diverge. **All SerpApi calls go through one client module**, which records every call for the quota budget and can be swapped for another provider.

**Stack (my calls):** TypeScript throughout · Next.js · Postgres (hosted, e.g. Neon free tier) · Stripe (Checkout + Customer Portal + webhooks) · Resend for email · email-link sign-in · Anthropic TypeScript SDK for AI search.

## 7. Watches

Two kinds, one table.

**Common fields:** `check_in`, `check_out`, `adults`, `children_ages[]`, `max_price_per_night` (USD), `status` (`active` | `ended` | `booked` | `paused`).

**Area watch:** `place_query` (text sent as SerpApi `q`, e.g. "Patong, Phuket, Thailand") + optional filters: `min_hotel_class` (2–5), `min_guest_rating` (3.5 / 4.0 / 4.5), `amenities[]`, `free_cancellation_only`.
**Hotel watch (Traveler only):** `property_token` + hotel name.

**One room only in v1** (*my call*): SerpApi's Google Hotels search has no rooms parameter. "2 rooms" goes into the AI's `unsupported` list and the form has no rooms field.

**Budget is per night** (*my call*), matching how Google Hotels quotes prices. Which price it's compared against (with or without taxes) is settled by verification item 1 in §4. *Preferred:* compare against the price **including** taxes & fees when SerpApi provides it, since that is what the user actually pays.

**Lifecycle**
- A watch **ends** automatically when the check-in date arrives.
- The user can mark a watch **booked** (stops checks/alerts) or delete it.
- If a Traveler subscription lapses, watches beyond the Nomad allowance are **paused**, not deleted. *My call.*

## 8. AI search

The user types e.g. *"Phuket next month, 2 adults, 4 star, with a pool, under $150"*. Claude converts it into the same JSON the manual form produces. The form is shown **pre-filled**, the user edits/confirms, then saves. Nothing is saved straight from AI output.

**Filter JSON (shared schema):**
```json
{
  "kind": "area",                          // "area" | "hotel"
  "place_query": "Patong, Phuket, Thailand", // area: place; hotel: hotel name + city
  "check_in": "2027-01-20",
  "check_out": "2027-01-22",
  "adults": 2,
  "children_ages": [],
  "max_price_per_night": { "amount": 150, "currency": "USD" },
  "min_hotel_class": 4,
  "min_guest_rating": null,
  "amenities": ["pool"],                    // fixed list we can map to SerpApi amenity IDs
  "free_cancellation_only": false,
  "missing": [],                            // fields the AI could not determine → app asks the user
  "unsupported": []                         // requests we can't filter on → shown to the user
}
```

**Rules**
- **Model:** Claude Opus 5.5 (`claude-opus-5-5`), ~$0.01 per search. Claude Haiku 5.5 is a much cheaper option the owner may choose later.
- **Schema enforced:** Claude structured outputs (`output_config.format` with the JSON schema). Values are still validated in code: dates in the future, check-out after check-in, positive budget, sensible guest counts.
- **Relative dates:** every request includes today's date and the user's timezone. "Next month" without days → `check_in`/`check_out` listed in `missing`; the app asks instead of guessing.
- **Amenities:** the schema allows only amenities from a fixed list mapped to SerpApi's amenity IDs. Anything else (e.g. "near the night market") goes to `unsupported`.
- **"4 star"** → `min_hotel_class: 4`. "Highly rated" → `min_guest_rating: 4.0`.
- **Total budgets:** "under $500 total" → converted to per night (÷ nights) and shown to the user.
- **Plan check:** a Nomad user who asks for a specific hotel is shown the upgrade prompt.
- **No SerpApi search happens during AI search for area watches**: `place_query` is used as-is at check time. The form shows the place text so the user can correct it.

## 9. Picking a hotel (hotel watches)

- After the user submits a hotel name (from the form or AI search), the app makes **one** autocomplete search and shows the suggestions. The user picks one; its `property_token` is saved.
- **No live type-ahead autocomplete:** every keystroke would cost a search. *My call.*
- Results are cached in the DB by query text, so repeated lookups are free.
- From any area alert or dashboard listing, Traveler users can tap **"Watch this hotel"**: the `property_token` is already known, so no lookup is needed.

## 10. Worker and quota budget

Started with `npm run worker` on the local machine; wakes up every hour and decides what to check.

**Quota budget (core of the free plan)**
- Credits left this billing month are read from SerpApi's account endpoint (or, if unavailable, counted locally from our own call log).
- **Daily allowance** = credits left ÷ days left in the billing month, minus a small reserve (*my call: 10 searches*) for hotel lookups on the website.
- Each hour, the worker spends at most its share of the daily allowance on due checks. When the allowance is used up, remaining checks wait for the next day.

**Which watches get checked first**
1. Traveler watches (oldest check first).
2. Nomad watches whose user hasn't used the free alert yet.
3. Nomad watches that would only produce teasers.

**Check frequency targets** (achieved only when the budget allows): Traveler every 12 hours, Nomad before free alert every 24 hours, Nomad teaser-only every 48 hours. *My calls.* On the free plan, actual frequency is lower; see capacity below.

**Each check**
1. Call SerpApi (area check or hotel check, §4). Identical requests from different watches within the same hour are made once; SerpApi's 1-hour cache covers the rest for free.
2. Treat errors and empty results as "no data," never as a price change. Retry failed calls up to 2 times with backoff.
3. **Store every hotel returned** in price history (property, dates, guests, source site, price with/without taxes, free cancellation, checked_at). An area check stores up to ~20 hotels, which builds history for below-usual alerts later.
4. Evaluate alerts (§11) and send emails (§12).

Runs must be safe to restart (e.g. laptop sleeps): no duplicate alerts, no double-spent checks.

**Capacity**
- **Free plan (250/month ≈ 8/day):** enough for development and a handful of real watches checked about once a day. Example: 4 watches checked daily = ~120/month, leaving room for testing.
- **Upgrade signal:** the worker logs a warning when Traveler watches fall behind their 12-hour target for more than a day. That's the cue to move to a paid plan.
- **At ~100 users** (20 Traveler with ~6 watches each, 80 Nomad): ~9,600 searches/month at the frequencies above → Production plan, $150/month.
- **Run report:** each hour logs searches used, failures, credits left, and watches overdue.

## 11. Alert rules (v1: budget alerts)

For each check, take each hotel's **lowest current price** (per §7 on taxes).

- **Area watch:** for every hotel in the results that meets the filters and is ≤ `max_price_per_night`.
- **Hotel watch:** for that one hotel.
- **First alert:** the hotel hasn't been alerted for this watch before → alert.
- **Re-alert:** only if the price is at least **5% lower** than the last price we alerted for this hotel on this watch. *My call* (prevents spam from prices bouncing around $149/$151).
- **Nomad gating:** if the user hasn't used their free alert (`users.free_alert_used_at` is null), the email is full and `free_alert_used_at` is set in the same transaction. Every later alert for a Nomad user is a **teaser** (count + area, no hotel names/prices/links). Teaser alerts are recorded in full, so upgrading reveals them on the dashboard.

**Later: below-usual deals.** When a hotel has ≥14 days of history for comparable dates, alert when the current price is well below its usual level (threshold designed in that phase).

## 12. Email

- **One email per user per worker run** listing all new alerts, grouped by watch. Not one email per hotel.
- Each hotel line: name, hotel class, guest rating, lowest price per night (labeled with or without taxes & fees), which booking site, free cancellation if offered, and a link.
- **Link target:** the booking site's link from `prices[]` if SerpApi provides one; otherwise the hotel's Google Hotels page. Settled by verification item 2 in §4.
- Every email has an **unsubscribe** link (per watch and global) and our sender identity (required by email law).
- Sender: Resend, with the app's domain verified (SPF/DKIM).

**Sending is behind a small "alert channel" interface** (`send(user, alerts)`) so WhatsApp can be added later as another implementation.

## 13. Accounts and billing

- **Sign-in:** email magic link. The email is also the alert address.
- **Plans:** `nomad` (default) or `traveler`.
- **Stripe:** Checkout for subscribing, Customer Portal for cancel/update card, webhooks to update `plan` and subscription status. USD only.
- Upgrade prompts appear in teaser emails, on the "Watch this hotel" button, and when Nomad limits are hit.
- On cancellation: plan reverts to `nomad` at the end of the paid period; extra watches are paused.

## 14. Data model (outline)

- **users:** id, email, timezone, plan, stripe_customer_id, subscription_status, free_alert_used_at, created_at
- **hotels:** property_token, name, hotel_class, guest_rating, review_count, lat, lng, amenities, image_url, last_seen_at
- **hotel_lookups:** query text → autocomplete suggestions (cache)
- **watches:** id, user_id, kind, place_query | property_token, check_in, check_out, adults, children_ages, max_price_per_night, min_hotel_class, min_guest_rating, amenities, free_cancellation_only, status, created_via (`form` | `ai`), last_checked_at, created_at
- **price_checks:** property_token, check_in, check_out, adults, children_ages, source, price_per_night, price_per_night_before_taxes, free_cancellation, checked_at
- **alerts:** id, watch_id, property_token, price, source, is_teaser, emailed_at, created_at
- **alert_state:** watch_id, property_token, last_alerted_price
- **serpapi_calls:** id, engine, params hash, success, cached, called_at (quota log)

## 15. Screens

- **Home / search:** one text box ("Where and when are you going?") with a "fill in manually" link.
- **Watch form:** pre-filled from AI or blank; shows the `unsupported` notice and how prices are labeled.
- **Hotel picker:** suggestions from one autocomplete search; user picks one.
- **Dashboard:** the user's watches, status, last checked time, latest lowest price, past alerts (teasers blurred for Nomad), "Watch this hotel" on listed hotels (Traveler), "mark booked," delete.
- **Upgrade page:** Nomad vs Traveler comparison → Stripe Checkout.
- **Account:** email, plan, manage billing (Stripe portal), email preferences.

## 16. Risks

- **Free-plan quota** limits checks to roughly once a day for a few watches. The quota budget (§10) prevents running out mid-month; upgrading is required before real paid usage.
- **Cost vs revenue:** at ~100 users, ~$150/month SerpApi against ~$200/month from 20 Traveler users. Thin; depends on conversion.
- **SerpApi scrapes Google.** Legal Shield covers scraping claims only from the $150 plan. Check legal position before paid launch.
- **Unverified response details** (§4 list). Verify with a real key before building alerts on them.
- **Price legality/labeling:** US FTC rule expects lodging prices to include mandatory fees. Prefer the with-taxes price (§7). Legal check before paid launch.
- **Local worker downtime** means missed checks. Move to a host before significant paid usage.

## 17. Left to the builder

- ORM / migration tool, UI component library, folder layout, test framework.
- Mapping table from our amenity names to SerpApi amenity IDs (from SerpApi docs).
- Email template design.
- How the local worker is kept running (e.g. a simple loop process).
