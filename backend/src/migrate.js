import { readFile } from "node:fs/promises";
import { pool } from "./db.js";
try {
  await pool.query(
    await readFile(
      new URL("../migrations/002_features.sql", import.meta.url),
      "utf8",
    ),
  );
await pool.query(await readFile(new URL('../migrations/003_contact.sql',import.meta.url),'utf8'));
await pool.query(await readFile(new URL('../migrations/004_activity_passport.sql',import.meta.url),'utf8'));
  await pool.query(await readFile(new URL("../migrations/005_passport_workflow.sql", import.meta.url), "utf8"));
} finally {
  await pool.end();
}
