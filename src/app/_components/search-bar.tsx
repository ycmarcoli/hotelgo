"use client";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { DEFAULT_QUERY } from "~/lib/hotels";

import { ArrowRightIcon, PinIcon, SearchIcon } from "./icons";

type SearchBarProps = {
  query: string;
  onQueryChange: (value: string) => void;
  onSearch: (value: string) => void;
};

export function SearchBar({ query, onQueryChange, onSearch }: SearchBarProps) {
  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        onSearch(query);
      }}
      className="mt-4 flex w-full flex-col gap-3.5"
    >
      <label htmlFor="hotel-query" className="sr-only">
        Describe the hotel you want
      </label>
      <div className="border-foreground bg-card flex flex-wrap items-center gap-3 rounded-[22px] border-2 py-2.5 pr-2.5 pl-[22px] text-left shadow-[0_12px_32px_rgba(18,20,23,0.08)] focus-within:shadow-[0_0_0_4px_rgba(10,122,79,0.18),0_12px_32px_rgba(18,20,23,0.08)] sm:flex-nowrap">
        <SearchIcon className="text-foreground flex-none" />
        <Input
          id="hotel-query"
          type="text"
          autoComplete="off"
          placeholder={DEFAULT_QUERY}
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          className="placeholder:text-muted-foreground/80 h-14 flex-1 basis-[200px] rounded-none border-0 bg-transparent px-0 text-[21px] shadow-none focus-visible:ring-0 md:text-[21px]"
        />
        <Button type="submit" size="cta" className="w-full sm:w-auto">
          Search
          <ArrowRightIcon />
        </Button>
      </div>
      <p className="text-muted-foreground flex items-center justify-center gap-2 text-sm">
        <PinIcon />
        <span>
          Searching near{" "}
          <strong className="text-foreground">your location</strong>
        </span>
      </p>
    </form>
  );
}
