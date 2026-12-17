import type Anthropic from "@anthropic-ai/sdk";
import { expect, it, vi } from "vitest";
import { parseSearchQuery } from "~/lib/ai/parse-query";
import type { WatchFilter } from "~/lib/filter/schema";

const ctx = { today: "2026-12-16", timezone: "America/Vancouver" };
const filter: WatchFilter = {
  kind: "area",
  place_query: "Patong, Phuket",
  check_in: "",
  check_out: "",
  adults: 2,
  children_ages: [],
  max_price_per_night: { amount: 150, currency: "USD" },
  min_hotel_class: 4,
  min_guest_rating: null,
  amenities: ["pool"],
  free_cancellation_only: false,
  missing: ["check_in", "check_out"],
  unsupported: ["multiple rooms"],
};

function mockClient(parsed_output: unknown, stop_reason = "end_turn") {
  const parse = vi.fn().mockResolvedValue({ parsed_output, stop_reason });
  return {
    client: { beta: { messages: { parse } } } as unknown as Anthropic,
    parse,
  };
}

it("prefills the review form, preserving missing and unsupported items", async () => {
  const { client, parse } = mockClient(filter);
  expect(await parseSearchQuery("Phuket next month", ctx, client)).toEqual({
    ok: true,
    filter,
  });
  expect(parse.mock.calls[0]?.[0]).toMatchObject({
    model: "claude-opus-5-5",
    messages: [
      {
        role: "user",
        content:
          "Today is 2026-12-16 (America/Vancouver).\n\nPhuket next month",
      },
    ],
    output_config: {
      effort: "low",
      format: { type: "json_schema" },
    },
  });
});

it("rejects refusals, missing or malformed output and provider errors", async () => {
  const { client, parse } = mockClient(filter, "refusal");
  for (const mock of [
    client,
    mockClient(null).client,
    mockClient({ kind: "area" }).client,
  ]) {
    expect((await parseSearchQuery("x", ctx, mock)).ok).toBe(false);
  }
  parse.mockRejectedValue(new Error("provider failure"));
  expect((await parseSearchQuery("x", ctx, client)).ok).toBe(false);
});
