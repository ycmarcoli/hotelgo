import { createHash } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { and, eq, gt, isNotNull, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "~/lib/db/client";
import type {
  AreaQuery,
  HotelQuery,
  HotelOffer,
  HotelSuggestion,
} from "~/lib/types";
import { serpapiCalls as calls } from "~/server/db/schema";
import { areaParams, hotelParams, locale } from "./params";
import { parseProperties, parseProperty, parseSuggestions } from "./parse";

export type SerpResult<T> =
  { ok: true; data: T; cached?: boolean } | { ok: false; error: string };
export interface SerpClient {
  searchArea(q: AreaQuery): Promise<SerpResult<HotelOffer[]>>;
  checkHotel(q: HotelQuery): Promise<SerpResult<HotelOffer | null>>;
  autocompleteHotel(text: string): Promise<SerpResult<HotelSuggestion[]>>;
  getAccount(): Promise<{ searchesLeft: number; resetAt: Date | null } | null>;
}

const HOUR = 3600000;
const account = z.object({
  total_searches_left: z.number().nullish(),
  plan_searches_left: z.number().nullish(),
  plan_renewal_date: z.string().nullish(),
});
const status = z.object({
  error: z.string().optional(),
  search_metadata: z.object({ status: z.string().optional() }).optional(),
});

// Serialize only the quota decision, never an HTTP request. Pending calls
// count toward both limits. A crashed caller's lease outlives the timeout.
async function reserve<T>(db: Db, params: Record<string, string>) {
  const paramsHash = createHash("sha256")
    .update(
      JSON.stringify(
        Object.entries(params).sort(([a], [b]) => a.localeCompare(b)),
      ),
    )
    .digest("hex");
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext('hotelgo_serpapi_quota'))`,
    );
    const now = new Date();
    const hourAgo = new Date(now.getTime() - HOUR);
    const monthStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
    );
    await tx
      .update(calls)
      .set({ response: null })
      .where(and(isNotNull(calls.response), lte(calls.calledAt, hourAgo)));
    await tx
      .update(calls)
      .set({ pending: false })
      .where(
        and(
          eq(calls.pending, true),
          lte(calls.calledAt, new Date(now.getTime() - 120000)),
        ),
      );
    const [hit] = await tx
      .select({ response: calls.response, pending: calls.pending })
      .from(calls)
      .where(
        and(
          eq(calls.paramsHash, paramsHash),
          gt(calls.calledAt, hourAgo),
          or(eq(calls.pending, true), isNotNull(calls.response)),
        ),
      )
      .limit(1);
    if (hit?.pending)
      return { error: "An identical search is already running." } as const;
    if (hit) return { cached: (hit.response as { data: T }).data } as const;
    const [usage] = await tx
      .select({
        hourly:
          sql<number>`count(*) filter (where ${calls.calledAt} > ${hourAgo.toISOString()})`.mapWith(
            Number,
          ),
        monthly:
          sql<number>`count(*) filter (where ${calls.calledAt} >= ${monthStart.toISOString()})`.mapWith(
            Number,
          ),
      })
      .from(calls)
      .where(
        and(
          eq(calls.cached, false),
          or(eq(calls.pending, true), eq(calls.success, true)),
          gt(
            calls.calledAt,
            new Date(Math.min(hourAgo.getTime(), monthStart.getTime()) - 1),
          ),
        ),
      );
    if (!usage || usage.hourly >= 50 || usage.monthly >= 250)
      return {
        error: "Search quota reached. Please try again later.",
      } as const;
    const [row] = await tx
      .insert(calls)
      .values({
        paramsHash,
        engine: params.engine!,
        success: false,
        pending: true,
        calledAt: now,
      })
      .returning({ id: calls.id });
    return { id: row!.id } as const;
  });
}

export function createSerpClient({
  db,
  apiKey,
  fetchImpl = fetch,
  sleep = wait,
}: {
  db: Db;
  apiKey: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}): SerpClient {
  function request(endpoint: string, params: Record<string, string>) {
    const query = new URLSearchParams({ ...params, api_key: apiKey });
    return fetchImpl(
      "https://serpapi.com/" + endpoint + ".json?" + query.toString(),
      { cache: "no-store", signal: AbortSignal.timeout(30000) },
    );
  }

  async function search<T>(
    params: Record<string, string>,
    parse: (body: unknown) => T,
  ): Promise<SerpResult<T>> {
    if (!apiKey) return { ok: false, error: "Hotel search is not configured." };
    for (const delay of [0, 500, 1500]) {
      if (delay) await sleep(delay);
      const claim = await reserve<T>(db, params);
      if (claim.error !== undefined) return { ok: false, error: claim.error };
      if (claim.id === undefined)
        return { ok: true, data: claim.cached, cached: true };
      let response: Response | undefined;
      let body: unknown;
      try {
        response = await request("search", params);
        body = await response.json();
      } catch {
        /* Don't return fetch errors containing request URLs. */
      }
      const result = status.safeParse(body);
      const message = result.data?.error;
      const success =
        !!response?.ok &&
        result.success &&
        !message &&
        result.data.search_metadata?.status !== "Error";
      const data = success ? { data: parse(body) } : null;
      await db
        .update(calls)
        .set({ success, pending: false, response: data })
        .where(eq(calls.id, claim.id));
      if (data) return { ok: true, data: data.data };
      if (response && response.status < 500)
        return {
          ok: false,
          error:
            message?.replaceAll(apiKey, "[redacted]") ?? "Hotel search failed.",
        };
    }
    return { ok: false, error: "Hotel search is temporarily unavailable." };
  }

  return {
    searchArea: (q) => search(areaParams(q), parseProperties),
    checkHotel: (q) =>
      search(hotelParams(q), (body) => parseProperty(body, q.propertyToken)),
    autocompleteHotel: (text) =>
      search(
        { ...locale, engine: "google_hotels_autocomplete", q: text.trim() },
        parseSuggestions,
      ),
    async getAccount() {
      if (!apiKey) return null;
      try {
        const response = await request("account", {});
        if (!response.ok) return null;
        const info = account.parse(await response.json());
        const searchesLeft =
          info.total_searches_left ?? info.plan_searches_left;
        if (searchesLeft == null) return null;
        const renewal = Date.parse(info.plan_renewal_date ?? "");
        return {
          searchesLeft,
          resetAt: Number.isFinite(renewal) ? new Date(renewal) : null,
        };
      } catch {
        return null;
      }
    },
  };
}
