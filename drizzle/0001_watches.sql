CREATE TABLE "hotelgo_alert_state" (
	"watchId" text NOT NULL,
	"propertyToken" text NOT NULL,
	"lastAlertedPrice" double precision NOT NULL,
	CONSTRAINT "hotelgo_alert_state_watchId_propertyToken_pk" PRIMARY KEY("watchId","propertyToken")
);
--> statement-breakpoint
ALTER TABLE "hotelgo_alert_state" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "hotelgo_alert" (
	"id" text PRIMARY KEY NOT NULL,
	"watchId" text NOT NULL,
	"propertyToken" text NOT NULL,
	"price" double precision NOT NULL,
	"source" text,
	"link" text,
	"freeCancellation" boolean DEFAULT false NOT NULL,
	"isTeaser" boolean DEFAULT false NOT NULL,
	"deliveryId" text,
	"emailedAt" timestamp with time zone,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "hotelgo_alert" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "hotelgo_hotel_lookup" (
	"query" text PRIMARY KEY NOT NULL,
	"suggestions" jsonb NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "hotelgo_hotel_lookup" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "hotelgo_hotel" (
	"propertyToken" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"hotelClass" integer,
	"guestRating" double precision,
	"reviewCount" integer,
	"lat" double precision,
	"lng" double precision,
	"amenities" text[] DEFAULT '{}' NOT NULL,
	"imageUrl" text,
	"lastSeenAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "hotelgo_hotel" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "hotelgo_price_check" (
	"id" serial PRIMARY KEY NOT NULL,
	"watchId" text,
	"propertyToken" text NOT NULL,
	"checkIn" date NOT NULL,
	"checkOut" date NOT NULL,
	"adults" integer NOT NULL,
	"childrenAges" integer[] DEFAULT '{}' NOT NULL,
	"source" text,
	"pricePerNight" double precision NOT NULL,
	"pricePerNightBeforeTaxes" double precision,
	"freeCancellation" boolean DEFAULT false NOT NULL,
	"checkedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "hotelgo_price_check" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "hotelgo_serpapi_call" (
	"id" serial PRIMARY KEY NOT NULL,
	"engine" text NOT NULL,
	"paramsHash" text NOT NULL,
	"success" boolean NOT NULL,
	"cached" boolean DEFAULT false NOT NULL,
	"calledAt" timestamp with time zone DEFAULT now() NOT NULL,
	"response" jsonb,
	"pending" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "hotelgo_serpapi_call" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "hotelgo_watch" (
	"id" text PRIMARY KEY NOT NULL,
	"userId" varchar(255) NOT NULL,
	"kind" text NOT NULL,
	"placeQuery" text,
	"propertyToken" text,
	"hotelName" text,
	"checkIn" date NOT NULL,
	"checkOut" date NOT NULL,
	"adults" integer DEFAULT 2 NOT NULL,
	"childrenAges" integer[] DEFAULT '{}' NOT NULL,
	"maxPricePerNight" double precision NOT NULL,
	"minHotelClass" integer,
	"minGuestRating" double precision,
	"amenities" text[] DEFAULT '{}' NOT NULL,
	"freeCancellationOnly" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"pauseReason" text,
	"createdVia" text DEFAULT 'form' NOT NULL,
	"lastCheckedAt" timestamp with time zone,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "hotelgo_watch" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "hotelgo_user" ADD COLUMN "timezone" text DEFAULT 'UTC' NOT NULL;--> statement-breakpoint
ALTER TABLE "hotelgo_user" ADD COLUMN "plan" text DEFAULT 'nomad' NOT NULL;--> statement-breakpoint
ALTER TABLE "hotelgo_user" ADD COLUMN "stripeCustomerId" text;--> statement-breakpoint
ALTER TABLE "hotelgo_user" ADD COLUMN "subscriptionStatus" text;--> statement-breakpoint
ALTER TABLE "hotelgo_user" ADD COLUMN "emailAlertsEnabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "hotelgo_user" ADD COLUMN "freeAlertUsedAt" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "hotelgo_user" ADD COLUMN "createdAt" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "hotelgo_alert_state" ADD CONSTRAINT "hotelgo_alert_state_watchId_hotelgo_watch_id_fk" FOREIGN KEY ("watchId") REFERENCES "public"."hotelgo_watch"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hotelgo_alert" ADD CONSTRAINT "hotelgo_alert_watchId_hotelgo_watch_id_fk" FOREIGN KEY ("watchId") REFERENCES "public"."hotelgo_watch"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hotelgo_price_check" ADD CONSTRAINT "hotelgo_price_check_watchId_hotelgo_watch_id_fk" FOREIGN KEY ("watchId") REFERENCES "public"."hotelgo_watch"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hotelgo_watch" ADD CONSTRAINT "hotelgo_watch_userId_hotelgo_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."hotelgo_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "watch_alert_idx" ON "hotelgo_alert" USING btree ("watchId","createdAt");--> statement-breakpoint
CREATE INDEX "delivery_idx" ON "hotelgo_alert" USING btree ("emailedAt");--> statement-breakpoint
CREATE INDEX "price_history_idx" ON "hotelgo_price_check" USING btree ("propertyToken","checkedAt");--> statement-breakpoint
CREATE INDEX "watch_history_idx" ON "hotelgo_price_check" USING btree ("watchId","checkedAt");--> statement-breakpoint
CREATE INDEX "serpapi_time_idx" ON "hotelgo_serpapi_call" USING btree ("calledAt");--> statement-breakpoint
CREATE INDEX "serpapi_cache_idx" ON "hotelgo_serpapi_call" USING btree ("paramsHash","calledAt");--> statement-breakpoint
CREATE INDEX "watch_owner_idx" ON "hotelgo_watch" USING btree ("userId","status");--> statement-breakpoint
CREATE INDEX "watch_due_idx" ON "hotelgo_watch" USING btree ("status","lastCheckedAt");--> statement-breakpoint
ALTER TABLE "hotelgo_user" ADD CONSTRAINT "hotelgo_user_email_unique" UNIQUE("email");--> statement-breakpoint
ALTER TABLE "hotelgo_user" ADD CONSTRAINT "hotelgo_user_stripeCustomerId_unique" UNIQUE("stripeCustomerId");--> statement-breakpoint
UPDATE "hotelgo_user" AS u
SET "stripeCustomerId" = s."stripeCustomerId", "subscriptionStatus" = s.status,
    plan = CASE WHEN s.status IN ('active','trialing','past_due') THEN 'traveler' ELSE 'nomad' END
FROM "hotelgo_subscription" AS s
WHERE s."userId" = u.id;
