import { relations } from "drizzle-orm";
import { index, pgTableCreator, primaryKey } from "drizzle-orm/pg-core";
import type { AdapterAccount } from "next-auth/adapters";
import type {
  HotelSuggestion,
  Plan,
  WatchStatus,
  WatchKind,
} from "~/lib/types";
import type { Amenity } from "~/lib/filter/schema";

/**
 * This is an example of how to use the multi-project schema feature of Drizzle ORM. Use the same
 * database instance for multiple projects.
 *
 * @see https://orm.drizzle.team/docs/goodies#multi-project-schema
 */
export const createTable = pgTableCreator((name) => `hotelgo_${name}`);

export const posts = createTable(
  "post",
  (d) => ({
    id: d.integer().primaryKey().generatedByDefaultAsIdentity(),
    name: d.varchar({ length: 256 }),
    createdById: d
      .varchar({ length: 255 })
      .notNull()
      .references(() => users.id),
    createdAt: d
      .timestamp({ withTimezone: true })
      .$defaultFn(() => /* @__PURE__ */ new Date())
      .notNull(),
    updatedAt: d.timestamp({ withTimezone: true }).$onUpdate(() => new Date()),
  }),
  (t) => [
    index("created_by_idx").on(t.createdById),
    index("name_idx").on(t.name),
  ],
);

export const users = createTable("user", (d) => ({
  id: d
    .varchar({ length: 255 })
    .notNull()
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: d.varchar({ length: 255 }),
  email: d.varchar({ length: 255 }).notNull().unique(),
  timezone: d.text().notNull().default("UTC"),
  plan: d.text().$type<Plan>().notNull().default("nomad"),
  stripeCustomerId: d.text().unique(),
  subscriptionStatus: d.text(),
  emailAlertsEnabled: d.boolean().notNull().default(true),
  freeAlertUsedAt: d.timestamp({ withTimezone: true }),
  createdAt: d.timestamp({ withTimezone: true }).defaultNow().notNull(),
  emailVerified: d
    .timestamp({
      mode: "date",
      withTimezone: true,
    })
    .$defaultFn(() => /* @__PURE__ */ new Date()),
  image: d.varchar({ length: 255 }),
}));

export const usersRelations = relations(users, ({ many }) => ({
  accounts: many(accounts),
}));

/**
 * Stripe billing state, one row per user who has ever opened checkout.
 *
 * Users with no row, or with a subscription that isn't active, are on the free
 * Nomad plan. Stripe is the source of truth: this row is overwritten from
 * Stripe's latest data on every webhook (see `syncStripeCustomer`).
 */
export const subscriptions = createTable(
  "subscription",
  (d) => ({
    userId: d
      .varchar({ length: 255 })
      .notNull()
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    stripeCustomerId: d.varchar({ length: 255 }).notNull().unique(),
    stripeSubscriptionId: d.varchar({ length: 255 }).unique(),
    stripePriceId: d.varchar({ length: 255 }),
    // Stripe subscription status: active, trialing, past_due, canceled, ...
    status: d.varchar({ length: 32 }),
    currentPeriodEnd: d.timestamp({ mode: "date", withTimezone: true }),
    cancelAtPeriodEnd: d.boolean().notNull().default(false),
    updatedAt: d
      .timestamp({ withTimezone: true })
      .$defaultFn(() => /* @__PURE__ */ new Date())
      .$onUpdate(() => new Date())
      .notNull(),
  }),
  (t) => [index("subscription_status_idx").on(t.status)],
).enableRLS();

export const accounts = createTable(
  "account",
  (d) => ({
    userId: d
      .varchar({ length: 255 })
      .notNull()
      .references(() => users.id),
    type: d.varchar({ length: 255 }).$type<AdapterAccount["type"]>().notNull(),
    provider: d.varchar({ length: 255 }).notNull(),
    providerAccountId: d.varchar({ length: 255 }).notNull(),
    refresh_token: d.text(),
    access_token: d.text(),
    expires_at: d.integer(),
    token_type: d.varchar({ length: 255 }),
    scope: d.varchar({ length: 255 }),
    id_token: d.text(),
    session_state: d.varchar({ length: 255 }),
  }),
  (t) => [
    primaryKey({ columns: [t.provider, t.providerAccountId] }),
    index("account_user_id_idx").on(t.userId),
  ],
);

export const accountsRelations = relations(accounts, ({ one }) => ({
  user: one(users, { fields: [accounts.userId], references: [users.id] }),
}));

export const sessions = createTable(
  "session",
  (d) => ({
    sessionToken: d.varchar({ length: 255 }).notNull().primaryKey(),
    userId: d
      .varchar({ length: 255 })
      .notNull()
      .references(() => users.id),
    expires: d.timestamp({ mode: "date", withTimezone: true }).notNull(),
  }),
  (t) => [index("t_user_id_idx").on(t.userId)],
);

export const sessionsRelations = relations(sessions, ({ one }) => ({
  user: one(users, { fields: [sessions.userId], references: [users.id] }),
}));

export const verificationTokens = createTable(
  "verification_token",
  (d) => ({
    identifier: d.varchar({ length: 255 }).notNull(),
    token: d.varchar({ length: 255 }).notNull(),
    expires: d.timestamp({ mode: "date", withTimezone: true }).notNull(),
  }),
  (t) => [primaryKey({ columns: [t.identifier, t.token] })],
);

// Enable RLS separately to preserve the table types expected by the Auth.js adapter.
for (const table of [posts, users, accounts, sessions, verificationTokens]) {
  table.enableRLS();
}

export const hotels = createTable("hotel", (d) => ({
  propertyToken: d.text().primaryKey(),
  name: d.text().notNull(),
  hotelClass: d.integer(),
  guestRating: d.doublePrecision(),
  reviewCount: d.integer(),
  lat: d.doublePrecision(),
  lng: d.doublePrecision(),
  amenities: d.text().array().notNull().default([]),
  imageUrl: d.text(),
  lastSeenAt: d.timestamp({ withTimezone: true }).notNull().defaultNow(),
})).enableRLS();

export const hotelLookups = createTable("hotel_lookup", (d) => ({
  query: d.text().primaryKey(),
  suggestions: d.jsonb().$type<HotelSuggestion[]>().notNull(),
  createdAt: d.timestamp({ withTimezone: true }).notNull().defaultNow(),
})).enableRLS();

export const watches = createTable(
  "watch",
  (d) => ({
    id: d
      .text()
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: d
      .varchar({ length: 255 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: d.text().$type<WatchKind>().notNull(),
    placeQuery: d.text(),
    propertyToken: d.text(),
    hotelName: d.text(),
    checkIn: d.date().notNull(),
    checkOut: d.date().notNull(),
    adults: d.integer().notNull().default(2),
    childrenAges: d.integer().array().notNull().default([]),
    maxPricePerNight: d.doublePrecision().notNull(),
    minHotelClass: d.integer(),
    minGuestRating: d.doublePrecision(),
    amenities: d.text().array().$type<Amenity[]>().notNull().default([]),
    freeCancellationOnly: d.boolean().notNull().default(false),
    status: d.text().$type<WatchStatus>().notNull().default("active"),
    pauseReason: d.text().$type<"plan" | "unsubscribe">(),
    createdVia: d.text().$type<"form" | "ai">().notNull().default("form"),
    lastCheckedAt: d.timestamp({ withTimezone: true }),
    createdAt: d.timestamp({ withTimezone: true }).notNull().defaultNow(),
  }),
  (t) => [
    index("watch_owner_idx").on(t.userId, t.status),
    index("watch_due_idx").on(t.status, t.lastCheckedAt),
  ],
).enableRLS();

export const priceChecks = createTable(
  "price_check",
  (d) => ({
    id: d.serial().primaryKey(),
    watchId: d.text().references(() => watches.id, { onDelete: "set null" }),
    propertyToken: d.text().notNull(),
    checkIn: d.date().notNull(),
    checkOut: d.date().notNull(),
    adults: d.integer().notNull(),
    childrenAges: d.integer().array().notNull().default([]),
    source: d.text(),
    pricePerNight: d.doublePrecision().notNull(),
    pricePerNightBeforeTaxes: d.doublePrecision(),
    freeCancellation: d.boolean().notNull().default(false),
    checkedAt: d.timestamp({ withTimezone: true }).notNull().defaultNow(),
  }),
  (t) => [
    index("price_history_idx").on(t.propertyToken, t.checkedAt),
    index("watch_history_idx").on(t.watchId, t.checkedAt),
  ],
).enableRLS();

export const alerts = createTable(
  "alert",
  (d) => ({
    id: d
      .text()
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    watchId: d
      .text()
      .notNull()
      .references(() => watches.id, { onDelete: "cascade" }),
    propertyToken: d.text().notNull(),
    price: d.doublePrecision().notNull(),
    source: d.text(),
    link: d.text(),
    freeCancellation: d.boolean().notNull().default(false),
    isTeaser: d.boolean().notNull().default(false),
    deliveryId: d.text(),
    emailedAt: d.timestamp({ withTimezone: true }),
    createdAt: d.timestamp({ withTimezone: true }).notNull().defaultNow(),
  }),
  (t) => [
    index("watch_alert_idx").on(t.watchId, t.createdAt),
    index("delivery_idx").on(t.emailedAt),
  ],
).enableRLS();

export const alertState = createTable(
  "alert_state",
  (d) => ({
    watchId: d
      .text()
      .notNull()
      .references(() => watches.id, { onDelete: "cascade" }),
    propertyToken: d.text().notNull(),
    lastAlertedPrice: d.doublePrecision().notNull(),
  }),
  (t) => [primaryKey({ columns: [t.watchId, t.propertyToken] })],
).enableRLS();

export const serpapiCalls = createTable(
  "serpapi_call",
  (d) => ({
    id: d.serial().primaryKey(),
    engine: d.text().notNull(),
    paramsHash: d.text().notNull(),
    success: d.boolean().notNull(),
    cached: d.boolean().notNull().default(false),
    calledAt: d.timestamp({ withTimezone: true }).notNull().defaultNow(),
    response: d.jsonb(),
    pending: d.boolean().notNull().default(false),
  }),
  (t) => [
    index("serpapi_time_idx").on(t.calledAt),
    index("serpapi_cache_idx").on(t.paramsHash, t.calledAt),
  ],
).enableRLS();
