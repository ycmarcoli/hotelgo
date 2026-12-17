"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { Bell, Building2, MapPin } from "lucide-react";
import { Button } from "~/components/ui/button";
import {
  AMENITIES,
  WatchFilterSchema,
  type WatchFilter,
} from "~/lib/filter/schema";
import { LOWEST_INCLUDES_TAXES } from "~/lib/serpapi/config";
import type { Plan, WatchKind } from "~/lib/types";
import { createWatchAction, parseQueryAction } from "../actions";
import { HotelPicker } from "./HotelPicker";

export function WatchForm({
  plan,
  trip,
  draft,
}: {
  plan: Plan;
  trip: string;
  draft: boolean;
}) {
  // Consuming the draft cookie refreshes the server component. Keep the original
  // request visible alongside the extracted fields until the user saves.
  const [request] = useState(trip);
  const [filter, setFilter] = useState<WatchFilter>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(!!request);
  const started = useRef(false);
  useEffect(() => {
    if (!request || started.current) return;
    started.current = true;
    void parseQueryAction(
      request,
      Intl.DateTimeFormat().resolvedOptions().timeZone,
    )
      .then((result) =>
        result.ok ? setFilter(result.filter) : setError(result.error),
      )
      .catch(() =>
        setError("We couldn’t read your request. Fill in the details below."),
      )
      .finally(() => setLoading(false));
  }, [request]);

  return (
    <>
      {request && (
        <blockquote className="mb-5 border-l-2 pl-4 text-sm wrap-anywhere">
          “{request}”
        </blockquote>
      )}
      {draft && !request && (
        <p role="status" className="mb-4">
          Your trip description isn’t available in this browser. Fill in the
          details below or{" "}
          <Link className="underline" href="/">
            start again
          </Link>
          .
        </p>
      )}
      {error && (
        <p role="alert" className="mb-4 text-sm">
          {error}
        </p>
      )}
      {loading ? (
        <p role="status">Reading your trip details…</p>
      ) : (
        <ReviewForm plan={plan} filter={filter} />
      )}
    </>
  );
}

function readable(value: string) {
  return value
    .replaceAll("_", " ")
    .replace(/^./, (first) => first.toUpperCase())
    .replace("wifi", "Wi-Fi");
}

function ReviewForm({ plan, filter }: { plan: Plan; filter?: WatchFilter }) {
  const [kind, setKind] = useState<WatchKind>(filter?.kind ?? "area");
  const missing = filter?.missing ?? [];
  const [place, setPlace] = useState(
    missing.includes("place_query") ? "" : (filter?.place_query ?? ""),
  );
  const [errors, setErrors] = useState<string[]>([]);
  const [pending, save] = useTransition();
  const [upgrade, setUpgrade] = useState(false);
  const hotel = kind === "hotel";
  const locked = hotel && plan === "nomad";
  const unsupported = [...(filter?.unsupported ?? [])];
  if (hotel && filter) {
    if (filter.min_hotel_class) unsupported.push("hotel class");
    if (filter.min_guest_rating) unsupported.push("guest rating");
    unsupported.push(...filter.amenities.map(readable));
    if (filter.free_cancellation_only) unsupported.push("free cancellation");
  }
  const needs = (key: string) =>
    missing.some((item) => item === key || item.startsWith(key + "."));
  const field = (key: string) =>
    `mt-2 block w-full min-w-0 rounded-lg border px-3 py-3 font-normal text-base ${needs(key) ? "border-amber-600 bg-amber-50" : "border-input bg-card"}`;

  function submit(form: FormData) {
    const ages = form.get("ages");
    const raw = typeof ages === "string" ? ages.trim() : "";
    const choice = form.get("propertyToken");
    const token = typeof choice === "string" ? choice : "";
    if (needs("children_ages") && !raw) {
      setErrors(["Enter children’s ages or ‘none’ for adults only."]);
      return;
    }
    if (hotel && !token) {
      setErrors(["Find and select a hotel before saving."]);
      return;
    }
    const parsed = WatchFilterSchema.safeParse({
      kind,
      place_query: place,
      check_in: form.get("in"),
      check_out: form.get("out"),
      adults: Number(form.get("adults")),
      children_ages:
        !raw || raw.toLowerCase() === "none" ? [] : raw.split(",").map(Number),
      max_price_per_night: {
        amount: Number(form.get("budget")),
        currency: "USD",
      },
      min_hotel_class: Number(form.get("stars")) || null,
      min_guest_rating: Number(form.get("rating")) || null,
      amenities: form.getAll("amenities"),
      free_cancellation_only: form.has("flexible"),
      missing: [],
      unsupported,
    });
    if (!parsed.success) {
      setErrors([
        "Check your trip details and enter children’s ages as whole numbers separated by commas.",
      ]);
      return;
    }
    save(async () => {
      setErrors([]);
      const result = await createWatchAction(parsed.data, {
        createdVia: filter ? "ai" : "form",
        propertyToken: token,
      });
      setErrors(result.errors.map(readable));
      setUpgrade("reason" in result && !!result.reason && plan === "nomad");
    });
  }

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        submit(new FormData(event.currentTarget));
      }}
    >
      {missing.length > 0 && (
        <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-950">
          Please fill in{" "}
          {missing.map((item) => readable(item).toLowerCase()).join(", ")}{" "}
          before saving.
        </p>
      )}
      {unsupported.length > 0 && (
        <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-950">
          We can’t filter on {unsupported.join(", ")}.
        </p>
      )}

      <fieldset
        disabled={pending}
        className="bg-card space-y-5 rounded-2xl border p-5 text-sm font-medium shadow-sm sm:p-8"
      >
        <div className="bg-track grid grid-cols-2 gap-1 rounded-xl p-1">
          {(["area", "hotel"] as const).map((option) => (
            <button
              type="button"
              key={option}
              aria-pressed={kind === option}
              onClick={() => {
                setKind(option);
                setErrors([]);
              }}
              className="aria-pressed:bg-primary aria-pressed:text-primary-foreground flex min-h-12 items-center justify-center gap-2 rounded-lg px-1 font-semibold"
            >
              {option === "area" ? (
                <>
                  <MapPin size={17} aria-hidden />
                  Area
                </>
              ) : (
                <>
                  <Building2 size={17} aria-hidden />
                  Specific hotel
                </>
              )}
            </button>
          ))}
        </div>
        {locked && (
          <p className="bg-near-soft text-near-ink rounded-xl p-4">
            Watch a specific hotel with{" "}
            <Link href="/upgrade" className="underline">
              Traveler
            </Link>{" "}
            or choose an area for free.
          </p>
        )}
        <label className="block">
          {hotel ? "Hotel name and city" : "Destination"}
          <input
            type="text"
            className={field("place_query")}
            required
            maxLength={250}
            value={place}
            onChange={(event) => setPlace(event.target.value)}
            placeholder={hotel ? "Amari Phuket" : "Patong, Phuket, Thailand"}
          />
        </label>
        {hotel && !locked && <HotelPicker key={place} query={place} />}
        <div className="grid gap-4 sm:grid-cols-2">
          <label>
            Check-in
            <input
              type="date"
              className={field("check_in")}
              required
              name="in"
              defaultValue={needs("check_in") ? "" : filter?.check_in}
            />
          </label>
          <label>
            Check-out
            <input
              type="date"
              className={field("check_out")}
              required
              name="out"
              defaultValue={needs("check_out") ? "" : filter?.check_out}
            />
          </label>
          <label>
            Adults
            <input
              type="number"
              className={field("adults")}
              required
              min={1}
              max={6}
              name="adults"
              defaultValue={needs("adults") ? "" : (filter?.adults ?? 2)}
            />
          </label>
          <label>
            Children’s ages (1–17)
            <input
              type="text"
              className={field("children_ages")}
              name="ages"
              required={needs("children_ages")}
              placeholder="e.g. 5, 9 or none"
              defaultValue={
                needs("children_ages") ? "" : filter?.children_ages.join(", ")
              }
            />
          </label>
        </div>
        <p className="text-muted-foreground text-xs font-normal">
          One room for up to six adults and four children. Enter one age per
          child, separated by commas.
        </p>
        <label className="block">
          Maximum price per night (USD)
          <input
            type="number"
            className={field("max_price_per_night")}
            name="budget"
            required
            min={0.01}
            step={0.01}
            placeholder="150"
            defaultValue={
              needs("max_price_per_night")
                ? ""
                : (filter?.max_price_per_night.amount ?? "")
            }
          />
          <span className="text-muted-foreground mt-2 block text-xs font-normal">
            {LOWEST_INCLUDES_TAXES
              ? "Prices include taxes and fees."
              : "Prices are before taxes and fees."}
          </span>
        </label>

        {!hotel && (
          <>
            <div className="grid gap-4 border-t pt-5 sm:grid-cols-2">
              <label>
                Minimum hotel class
                <select
                  className={field("min_hotel_class")}
                  name="stars"
                  defaultValue={filter?.min_hotel_class ?? ""}
                >
                  <option value="">Any</option>
                  {[2, 3, 4, 5].map((value) => (
                    <option key={value} value={value}>
                      {value} stars
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Minimum guest rating
                <select
                  className={field("min_guest_rating")}
                  name="rating"
                  defaultValue={filter?.min_guest_rating ?? ""}
                >
                  <option value="">Any</option>
                  {[3.5, 4, 4.5].map((value) => (
                    <option key={value} value={value}>
                      {value.toFixed(1)} / 5
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <fieldset>
              <legend className="mb-3">Amenities</legend>
              <div className="flex flex-wrap gap-2">
                {AMENITIES.map((key) => (
                  <label
                    key={key}
                    className="has-checked:bg-deal-soft has-checked:border-deal flex cursor-pointer items-center gap-2 rounded-full border px-3 py-2.5 font-normal"
                  >
                    <input
                      name="amenities"
                      type="checkbox"
                      value={key}
                      defaultChecked={filter?.amenities.includes(key)}
                    />
                    {readable(key)}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="flex cursor-pointer items-center gap-2 py-2">
              <input
                name="flexible"
                type="checkbox"
                defaultChecked={filter?.free_cancellation_only}
              />
              Free cancellation only
            </label>
          </>
        )}
      </fieldset>
      {errors.length > 0 && (
        <div role="alert" className="text-destructive space-y-1 text-sm">
          {errors.map((error) => (
            <p key={error}>{error}</p>
          ))}
          {upgrade && (
            <Link href="/upgrade" className="underline">
              Compare Traveler limits
            </Link>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Link
          href="/dashboard"
          className="text-sm underline underline-offset-4"
        >
          Cancel
        </Link>
        <Button size="cta" type="submit" disabled={pending || locked}>
          <Bell />
          {pending ? "Saving…" : "Confirm watch"}
        </Button>
      </div>
    </form>
  );
}
