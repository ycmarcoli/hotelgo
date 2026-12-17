# HotelGo

HotelGo watches hotel prices for a trip and sends a single email with new matches from each check. The Next.js website and the local Node worker share Postgres. Both must point to the same database and use the same `AUTH_SECRET`.

## Local setup

Use Node 22.24 or later in the Node 22 series, pnpm 10.12.1 and a development Postgres database. The repository uses pnpm for dependencies.

1. Run `pnpm install --frozen-lockfile`. Copy `.env.example` to `.env` only if you do not already have one.
2. Set the variables below. Use a direct or session-pooled connection for migrations and an application role that can access the tables with row-level security enabled. The schema assumes the trusted server connects as the table owner. Never expose the connection string to the browser.
3. Review the SQL in `drizzle/` and run `pnpm db:migrate` against the development database. The first migration supports the existing HotelGo tables created by Drizzle push. The second adds watch tables and copies subscription status and plan into accounts. Existing user email addresses must be unique. Resolve any duplicates before migrating. Use migrations going forward.
4. Start the website with `pnpm dev` and open [HotelGo](http://localhost:3000). Run `npm run worker -- --once` in a second terminal for one check, or `npm run worker` to check at startup and the top of each hour. The worker uses real search credits and sends real emails when configured.
5. For deployment, migrate the target database and set both public URLs to the site's HTTPS origin. Use `pnpm build` and `pnpm start` for a production build. Run a single separate worker on an always-on machine. If it sleeps, checks resume when it wakes or restarts.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres connection for Drizzle, the website and the worker. The app never selects `DATABASE_URL_PROD` automatically. |
| `AUTH_SECRET` | Long random secret for Auth.js and signed unsubscribe links. Rotating it invalidates existing links. |
| `AUTH_URL`, `APP_URL` | Set both to the exact origin, e.g. `http://localhost:3000`. Auth.js uses the first for callbacks and host validation. Email and checkout links use the second. |
| `AUTH_RESEND_KEY`, `EMAIL_FROM` | Resend API key and verified sender, e.g. `HotelGo <alerts@your-domain.example>`. Verify the sending domain and its DNS records with Resend. Enables email-link sign-in and worker delivery. |
| `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` | Optional Google sign-in. Register `http://localhost:3000/api/auth/callback/google` and your deployed callback in Google Auth Platform. Discord uses the corresponding Discord keys and `/api/auth/callback/discord`. |
| `ANTHROPIC_API_KEY` | Enables Claude-assisted search. Without it the review page retains the request and offers manual entry. |
| `SERPAPI_API_KEY` | Required for hotel lookup and worker checks. Area creation never runs a price search. |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_TRAVELER` | Checkout, webhook signing and optional explicit Traveler price. |

## Watches and alerts

Describe a trip on the homepage or use **Fill in manually**. Review the destination, exact dates, guests, filters and maximum nightly price in USD. A watch covers one room for up to 30 nights. Unsupported requests appear in the review form. The hotel picker searches only when submitted and only offers properties with a provider token. If the result contains generic text only, try a more specific address or select a hotel from an area alert.

| Plan | Active limits | Full alerts | Target check interval |
| --- | --- | --- | --- |
| Nomad, free | 1 area | First matching batch per account, then counts only | 24 hours before the first alert, then 48 hours |
| Traveler, $10/month | 5 areas and 20 hotels | Every batch, including access to earlier teasers | 12 hours |

Prices use the after-tax nightly rate, with the provider's lowest field as a fallback. Some area results omit the booking site. In that case HotelGo links to Google Hotels. Free-cancellation watches require a confirmed cancellable rate. A repeat alert needs another drop of at least 5% from the last alerted price for that watch and hotel. Every priced result goes into history. Deleting a watch removes its alerts and detaches its price history.

The worker prioritizes Traveler, then Nomad accounts awaiting their first full alert, then teaser-only watches. It spreads the available searches over the billing period with 10 credits reserved for lookups, a 250-search monthly fallback and a 50-search hourly cap. Identical requests share a one-hour cache. Empty results and provider failures leave the watch due. Inspect the worker's JSON report for usage, failures and overdue Traveler checks. Check the provider account if Traveler checks fall more than 24 hours behind schedule.

Each check stores its alert state and email batch in one transaction per user. The worker retries unsent batches with the original Resend idempotency key. Per-watch unsubscribe pauses checks after confirmation. Global unsubscribe disables email while keeping dashboard alerts. Booked watches stop immediately. Watches end on check-in day in the account time zone.

## Stripe billing

1. Use Stripe test keys locally. Run `pnpm stripe:setup` to create the $10 monthly price and portal settings. You can also set `STRIPE_PRICE_TRAVELER` to an existing price ID. Otherwise the app uses the `hotelgo_traveler_monthly` lookup key.
2. Run `stripe listen --forward-to localhost:3000/api/stripe/webhook`. Put the signing secret in `STRIPE_WEBHOOK_SECRET` and restart the website.
3. At [/upgrade](http://localhost:3000/upgrade), use Stripe test card `4242 4242 4242 4242` with a future expiry and any CVC. Verify that **Watch this hotel** on an area alert copies its dates, guests and budget without another lookup.
4. Use **Manage billing** in [/account](http://localhost:3000/account) to cancel. Active, trialing and past-due subscriptions retain Traveler access. When the paid period ends, HotelGo keeps the newest area watch active and pauses the excess. Upgrading resumes future plan-paused watches within the limits. Unsubscribed watches stay paused.

For production configure a separate live product, portal and signed webhook at `/api/stripe/webhook`. The setup script supports `--live --webhook-url=https://your-domain/api/stripe/webhook`. The webhook fetches the current subscription for the configured Traveler price before updating the plan.

## Verification

- `pnpm test`, `pnpm typecheck`, `pnpm exec eslint src tests scripts vitest.config.ts` and `pnpm build` cover the application and worker. Database tests use disposable PGlite databases with the same SQL migrations. The integration test replays trimmed provider responses. No actual email or Stripe transaction is needed.
- The five Claude tests run only if `ANTHROPIC_API_KEY` is exported into the test process. These tests make billable requests.
- `node --env-file=.env --import tsx scripts/verify-serpapi.ts` makes up to four live searches plus account requests. It replaces the trimmed fixtures. Review dates and expected sample results before repeating. Findings and remaining provider uncertainties are in [the design](docs/superpowers/specs/2026-12-16-hotelgo-price-alerts-design.md#live-sample-on-2026-12-16).
- For a live smoke test, sign in using a test inbox, create a future area watch with a realistic budget, run the worker once, and compare the dashboard and grouped email. Check a second run for duplicates. Confirm the per-watch unsubscribe link and check that the dashboard shows the watch as paused.
