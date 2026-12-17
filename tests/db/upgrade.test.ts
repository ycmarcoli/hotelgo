import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { test, expect } from "vitest";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { users } from "~/server/db/schema";

test("a pre-migrations database retains accounts and active subscriptions", async () => {
  const client = new PGlite();
  try {
    await client.exec(await readFile("drizzle/0000_existing.sql", "utf8"));
    await client.exec(`INSERT INTO hotelgo_user (id,email) VALUES ('existing','existing@example.test');
 INSERT INTO hotelgo_subscription ("userId","stripeCustomerId",status,"updatedAt") VALUES ('existing','cus_paid','active',now());`);
    const db = drizzle(client);
    await migrate(db, { migrationsFolder: "./drizzle" });
    expect(await db.select().from(users)).toMatchObject([
      {
        id: "existing",
        plan: "traveler",
        stripeCustomerId: "cus_paid",
        subscriptionStatus: "active",
      },
    ]);
  } finally {
    await client.close();
  }
});
