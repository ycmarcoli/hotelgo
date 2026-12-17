import { DrizzleAdapter } from "@auth/drizzle-adapter";
import { expect, test, vi } from "vitest";

import { createTestDb } from "~/lib/db/test-db";
import { getUserById, signInDestination } from "~/lib/session";
import {
  accounts,
  users,
  sessions,
  verificationTokens,
} from "~/server/db/schema";

vi.mock("~/server/auth", () => ({}));
vi.mock("~/server/db", () => ({}));

test("magic link accounts start on Nomad and tokens are single-use", async () => {
  const db = await createTestDb();
  const adapter = DrizzleAdapter(db, {
    usersTable: users,
    accountsTable: accounts,
    sessionsTable: sessions,
    verificationTokensTable: verificationTokens,
  });
  const email = "traveler@example.com";
  const user = await adapter.createUser!({
    id: crypto.randomUUID(),
    email,
    emailVerified: null,
  });
  expect(await getUserById(db, user.id)).toMatchObject({
    plan: "nomad",
    email,
  });
  expect(await getUserById(db, "missing")).toBeNull();

  const request = {
    identifier: email,
    token: "one-use",
    expires: new Date(Date.now() + 60000),
  };
  await adapter.createVerificationToken!(request);
  expect(await adapter.useVerificationToken!(request)).toMatchObject(request);
  expect(await adapter.useVerificationToken!(request)).toBeNull();
});

test("sign in only returns to a known page, preserving draft parameters", () => {
  expect(signInDestination("/watches/new?draft=1")).toBe(
    "/watches/new?draft=1",
  );
  expect(signInDestination("/upgrade")).toBe("/upgrade");
  for (const url of [
    "https://example.org",
    "//example.org",
    "/signin",
    "/api/auth/signout",
    undefined,
  ]) {
    expect(signInDestination(url)).toBe("/dashboard");
  }
});
