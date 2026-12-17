import { env } from "~/env";
import { db } from "~/server/db";
import { createEmailChannel } from "~/lib/email/channel";
import { createSerpClient } from "~/lib/serpapi/client";
import { runOnce } from "./run";
import { HOUR } from "./schedule";
import { setTimeout as sleep } from "node:timers/promises";

async function main() {
  if (
    !env.SERPAPI_API_KEY ||
    !env.AUTH_RESEND_KEY ||
    !env.EMAIL_FROM ||
    !env.APP_URL ||
    !env.AUTH_SECRET
  ) {
    console.error(
      "Set SERPAPI_API_KEY, AUTH_RESEND_KEY, EMAIL_FROM, APP_URL and AUTH_SECRET to run the worker.",
    );
    process.exitCode = 1;
    return;
  }
  const channel = createEmailChannel({
    appUrl: env.APP_URL,
    from: env.EMAIL_FROM,
    resendApiKey: env.AUTH_RESEND_KEY,
  });
  const serp = createSerpClient({ db, apiKey: env.SERPAPI_API_KEY });
  const once = process.argv.includes("--once");
  do {
    try {
      await runOnce({
        db,
        serp,
        channel,
        now: new Date(),
        log: (message, data) =>
          console.log(JSON.stringify({ message, ...data })),
      });
    } catch (error) {
      console.error(
        "Check failed",
        error instanceof Error ? error.name : "Unknown error",
      );
      if (once) process.exitCode = 1;
    }
    if (!once) await sleep(HOUR - (Date.now() % HOUR));
  } while (!once);
}
void main().finally(() => db.$client.end());
