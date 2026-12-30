import { migrate } from "drizzle-orm/node-postgres/migrator";
import { getDb, getPool } from "../src/db";

await migrate(getDb(), { migrationsFolder: "drizzle" });
await getPool().end();
console.log("Database is up to date.");
