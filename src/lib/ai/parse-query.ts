import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { WatchFilterSchema, type WatchFilter } from "~/lib/filter/schema";
import { SYSTEM_PROMPT } from "./prompt";

export async function parseSearchQuery(
  text: string,
  ctx: { today: string; timezone: string },
  client?: Anthropic,
): Promise<{ ok: true; filter: WatchFilter } | { ok: false; error: string }> {
  try {
    const result = await (client ?? new Anthropic()).beta.messages.parse({
      model: "claude-opus-5-5",
      max_tokens: 16_000,
      system: SYSTEM_PROMPT,
      messages: [
        {
          role: "user",
          content: `Today is ${ctx.today} (${ctx.timezone}).\n\n${text}`,
        },
      ],
      output_config: {
        format: zodOutputFormat(WatchFilterSchema),
        effort: "low",
      },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });
    const parsed = WatchFilterSchema.safeParse(result.parsed_output);
    if (result.stop_reason !== "refusal" && parsed.success)
      return { ok: true, filter: parsed.data };
    return {
      ok: false,
      error:
        "We couldn’t read the trip details. Try adding a destination, dates and a nightly budget.",
    };
  } catch {
    return {
      ok: false,
      error:
        "AI search is unavailable. You can still fill in the form manually.",
    };
  }
}
