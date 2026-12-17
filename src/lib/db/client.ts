import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type * as schema from "~/server/db/schema";
export { db } from "~/server/db";
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
