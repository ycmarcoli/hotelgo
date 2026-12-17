import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";

import { type Db } from "~/lib/db/client";
import { auth } from "~/server/auth";
import { db } from "~/server/db";
import { users } from "~/server/db/schema";

export type UserRow = typeof users.$inferSelect;

export async function getUserById(
  database: Db,
  id: string,
): Promise<UserRow | null> {
  const [user] = await database.select().from(users).where(eq(users.id, id));
  return user ?? null;
}

const destinations = new Set([
  "/",
  "/watches/new",
  "/dashboard",
  "/account",
  "/upgrade",
  "/pricing",
]);

export function signInDestination(path?: string) {
  return typeof path === "string" && destinations.has(path.split(/[?#]/, 1)[0]!)
    ? path
    : "/dashboard";
}

export async function requireUser(
  callbackUrl = "/dashboard",
): Promise<UserRow> {
  const session = await auth();
  const user = session?.user?.id && (await getUserById(db, session.user.id));
  if (!user)
    redirect(
      "/signin?callbackUrl=" +
        encodeURIComponent(signInDestination(callbackUrl)),
    );
  return user;
}
