import { getPool } from "../src/db";
import { DEMO_PASSWORD, seedDemo, wipe } from "../src/db/demo";

const { rows } = await getPool().query("select count(*) as n from users");
if (rows[0].n > 0 && !process.argv.includes("--reset")) {
  console.log("The database already has data. Run with --reset to erase it and start again.");
} else {
  await wipe();
  await seedDemo();
  console.log(`Demo company ready. Sign in as admin@shapla.test with password ${DEMO_PASSWORD}`);
}
await getPool().end();
