"use client";

import { useState, useTransition } from "react";
import { Button } from "~/components/ui/button";
import type { HotelSuggestion } from "~/lib/types";
import { lookupHotelAction } from "../actions";

export function HotelPicker({ query }: { query: string }) {
  const [hotels, setHotels] = useState<HotelSuggestion[]>([]);
  const [error, setError] = useState("");
  const [pending, search] = useTransition();
  return (
    <div>
      <Button
        type="button"
        size="card"
        variant="ink-outline"
        disabled={!query.trim() || pending}
        onClick={() =>
          search(async () => {
            setError("");
            const result = await lookupHotelAction(query);
            if (!result.ok || result.data.length === 0) {
              setError(
                result.ok
                  ? "No matching hotel. Try the full hotel name with the city or street address, or watch the area instead."
                  : result.error,
              );
              return;
            }
            setHotels(result.data);
          })
        }
      >
        {pending ? "Looking up hotels…" : "Find hotel"}
      </Button>
      {error && (
        <p className="text-destructive mt-3 text-sm" role="alert">
          {error}
        </p>
      )}
      {hotels.length > 0 && (
        <fieldset className="mt-4 space-y-2">
          <legend className="mb-2 text-sm font-semibold">
            Which hotel do you mean?
          </legend>
          {hotels.map((hotel) => (
            <label
              key={hotel.propertyToken}
              className="has-checked:border-deal has-checked:bg-deal-soft flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-3"
            >
              <input
                type="radio"
                name="propertyToken"
                value={hotel.propertyToken}
                required
              />
              <span className="font-medium">
                {hotel.name}
                {hotel.location && (
                  <span className="text-muted-foreground block text-sm font-normal">
                    {hotel.location}
                  </span>
                )}
              </span>
            </label>
          ))}
        </fieldset>
      )}
    </div>
  );
}
