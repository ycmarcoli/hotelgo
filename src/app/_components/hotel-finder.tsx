"use client";

import { useMemo, useState } from "react";

import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import {
  DEFAULT_QUERY,
  SAMPLE_HOTELS,
  SEARCH_SUGGESTIONS,
  SORT_OPTIONS,
  getBadge,
  parseQuery,
  sortHotels,
  type SortKey,
} from "~/lib/hotels";

import { HotelCard } from "./hotel-card";
import { CheckIcon } from "./icons";
import { SearchBar } from "./search-bar";

export function HotelFinder() {
  const [query, setQuery] = useState("");
  const [searched, setSearched] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey>("price");
  const [maxPrice, setMaxPrice] = useState<number | null>(null);

  const hotels = useMemo(() => {
    const matches =
      maxPrice === null
        ? SAMPLE_HOTELS
        : SAMPLE_HOTELS.filter((h) => h.pricePerNight <= maxPrice);
    return sortHotels(matches, sort);
  }, [sort, maxPrice]);

  function search(text: string) {
    const q = text.trim() || DEFAULT_QUERY;
    const parsed = parseQuery(q);
    setSearched(q);
    setSort(parsed.sort);
    setMaxPrice(parsed.maxPrice);
  }

  function clearSearch() {
    setQuery("");
    setSearched(null);
    setMaxPrice(null);
    setSort("price");
  }

  function changeSort(value: string) {
    // A single-choice toggle group sends "" when the active item is pressed again.
    const option = SORT_OPTIONS.find((o) => o.key === value);
    if (option) setSort(option.key);
  }

  const sortPhrase = SORT_OPTIONS.find((o) => o.key === sort)?.phrase;
  const resultLine = searched
    ? `Results for “${searched}” · ${hotels.length} ${hotels.length === 1 ? "hotel" : "hotels"} · sorted by ${sortPhrase}`
    : `Sample prices for 1 room, 1 night · sorted by ${sortPhrase}`;

  return (
    <>
      <section className="mx-auto flex max-w-[880px] flex-col items-center gap-5 px-6 pt-16 pb-14 text-center sm:pt-[72px]">
        <Badge
          asChild
          variant="deal"
          size="lg"
          className="gap-2 px-3.5 py-1.5 text-sm"
        >
          <p>
            <CheckIcon />
            Lowest price first, every time
          </p>
        </Badge>
        <h1 className="font-heading text-[clamp(40px,6vw,72px)] leading-[1.02] font-bold tracking-[-0.035em]">
          Just ask for the
          <br />
          cheapest hotel.
        </h1>
        <p className="text-muted-foreground max-w-[560px] text-[19px]">
          Type it the way you&apos;d say it. HotelGo checks the booking sites
          and puts the lowest price on top.
        </p>

        <SearchBar query={query} onQueryChange={setQuery} onSearch={search} />

        <div className="mt-1 flex flex-col items-center gap-2.5">
          <span className="text-muted-foreground text-[13px] font-semibold tracking-[0.06em] uppercase">
            Try asking
          </span>
          <div className="flex flex-wrap justify-center gap-2.5">
            {SEARCH_SUGGESTIONS.map((suggestion) => (
              <Button
                key={suggestion}
                type="button"
                variant="chip"
                size="pill"
                onClick={() => {
                  setQuery(suggestion);
                  search(suggestion);
                }}
              >
                {suggestion}
              </Button>
            ))}
          </div>
        </div>
      </section>

      <section
        id="nearby"
        aria-labelledby="nearby-heading"
        className="mx-auto max-w-[1200px] px-6 pt-6 pb-24"
      >
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2
              id="nearby-heading"
              className="font-heading text-[30px] font-bold tracking-[-0.02em]"
            >
              Hotels near you tonight
            </h2>
            <p
              aria-live="polite"
              className="text-muted-foreground mt-1 text-[15px]"
            >
              {resultLine}
            </p>
          </div>
          <ToggleGroup
            type="single"
            value={sort}
            onValueChange={changeSort}
            aria-label="Sort hotels"
            spacing={1.5}
            className="bg-track rounded-full p-1"
          >
            {SORT_OPTIONS.map((option) => (
              <ToggleGroupItem
                key={option.key}
                value={option.key}
                className="text-foreground hover:border-foreground data-[state=on]:bg-primary data-[state=on]:text-primary-foreground min-h-11 rounded-full border-[1.5px] border-transparent px-4 font-semibold hover:bg-transparent"
              >
                {option.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>

        {hotels.length > 0 ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(320px,100%),1fr))] gap-5">
            {hotels.map((hotel) => (
              <HotelCard
                key={hotel.id}
                hotel={hotel}
                badge={getBadge(hotel, hotels)}
              />
            ))}
          </div>
        ) : (
          <div className="border-input bg-card flex flex-col items-center gap-3 rounded-[18px] border-[1.5px] border-dashed px-6 py-12 text-center">
            <p className="text-lg font-semibold">
              No hotels nearby under ${maxPrice} tonight.
            </p>
            <Button
              type="button"
              variant="ink-outline"
              size="pill"
              onClick={clearSearch}
              className="px-5 text-base font-semibold"
            >
              Show all nearby hotels
            </Button>
          </div>
        )}
      </section>
    </>
  );
}
