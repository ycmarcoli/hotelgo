"use server";

import { and, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod/v4";
import { env } from "~/env";
import { parseSearchQuery } from "~/lib/ai/parse-query";
import { db } from "~/lib/db/client";
import {
  todayInZone,
  WatchFilterSchema,
  type WatchFilter,
} from "~/lib/filter/schema";
import { cachedSuggestions, lookupHotel } from "~/lib/hotels/lookup";
import { createSerpClient } from "~/lib/serpapi/client";
import { requireUser } from "~/lib/session";
import { createWatch, type CreateOptions } from "~/lib/watches/create";
import { users } from "~/server/db/schema";

const query = z.string().trim().min(1).max(400);

// Keep trip details out of callback URLs. A magic link can open in another tab.
export async function startSearchAction(form: FormData) {
  const parsed = query.safeParse(form.get("trip"));
  if (!parsed.success) redirect("/watches/new");
  (await cookies()).set(
    "hotelgo-trip",
    Buffer.from(parsed.data).toString("base64url"),
    {
      path: "/watches/new",
      maxAge: 900,
      sameSite: "lax",
      httpOnly: true,
      secure: env.NODE_ENV === "production",
    },
  );
  redirect("/watches/new?draft=1");
}

export async function parseQueryAction(text: string, timezone: string) {
  const user = await requireUser("/watches/new?draft=1");
  (await cookies()).delete({ name: "hotelgo-trip", path: "/watches/new" });
  const parsed = query.safeParse(text);
  if (!parsed.success)
    return {
      ok: false as const,
      error: "Enter a trip description of up to 400 characters.",
    };
  let zone = user.timezone;
  if (user.timezone === "UTC" && typeof timezone === "string") {
    try {
      const detected = new Intl.DateTimeFormat("en-US", {
        timeZone: timezone,
      }).resolvedOptions().timeZone;
      if (Intl.supportedValuesOf("timeZone").includes(detected))
        zone = detected;
    } catch {
      // Unsupported browser timezone. Use the account's saved timezone.
    }
  }
  if (user.timezone === "UTC" && zone !== "UTC") {
    await db
      .update(users)
      .set({ timezone: zone })
      .where(and(eq(users.id, user.id), eq(users.timezone, "UTC")));
  }
  if (!env.ANTHROPIC_API_KEY)
    return {
      ok: false as const,
      error: "AI search is unavailable. Fill in your watch details below.",
    };
  return parseSearchQuery(parsed.data, {
    timezone: zone,
    today: todayInZone(zone),
  });
}

export async function lookupHotelAction(text: string) {
  const user = await requireUser("/watches/new");
  if (user.plan !== "traveler")
    return { ok: false as const, error: "Hotel watches require Traveler." };
  const parsed = z.string().trim().min(1).max(250).safeParse(text);
  if (!parsed.success)
    return { ok: false as const, error: "Enter a hotel name and city." };
  if (!env.SERPAPI_API_KEY)
    return {
      ok: false as const,
      error: "Hotel lookup is unavailable right now.",
    };
  const result = await lookupHotel(
    db,
    createSerpClient({ db, apiKey: env.SERPAPI_API_KEY }),
    parsed.data,
  );
  return result.ok
    ? result
    : {
        ok: false as const,
        error: "Couldn’t look up hotels. Please try again later.",
      };
}

const options = z.object({
  createdVia: z.enum(["form", "ai"]),
  propertyToken: z.string().optional(),
});

export async function createWatchAction(
  filter: WatchFilter,
  opts: CreateOptions,
) {
  const user = await requireUser("/watches/new");
  const parsed = WatchFilterSchema.safeParse(filter);
  const origin = options.safeParse(opts);
  if (!parsed.success || !origin.success)
    return {
      ok: false as const,
      errors: ["Check your trip details and try again."],
    };
  const data = parsed.data;
  const selection =
    data.kind === "hotel" && user.plan === "traveler"
      ? (await cachedSuggestions(db, data.place_query))?.find(
          (hotel) => hotel.propertyToken === origin.data.propertyToken,
        )
      : undefined;
  const result = await createWatch(
    db,
    user,
    data,
    {
      createdVia: origin.data.createdVia,
      propertyToken: selection?.propertyToken,
      hotelName: selection?.name,
    },
    todayInZone(user.timezone),
  );
  if (result.ok) redirect("/dashboard");
  return result;
}
