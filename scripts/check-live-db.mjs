// Asks the live database whether it's ready for this version of the website.
// Stops the release if a migration hasn't been run, or if the tablet's
// functions answer someone who isn't logged in.
import { readdirSync, readFileSync } from "node:fs";

const env = Object.fromEntries(
  readFileSync(".env.production", "utf8").split("\n").filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]),
);
const call = (fn) =>
  fetch(`${env.VITE_SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: env.VITE_SUPABASE_ANON_KEY, "Content-Type": "application/json" },
    body: "{}",
  });
const stop = (msg) => {
  console.log(`::error title=Release held::${msg}`);
  process.exit(1);
};

const open = await call("kiosk_hosts");
if (open.ok) stop("The live database lets people use the tablet's functions without logging in. Run supabase/migrations/0003_close_public_access.sql.");
if (open.status >= 500) stop(`The live database isn't answering (${open.status}). Check that the Supabase project is awake, then re-run this job.`);

const files = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort();
const wanted = parseInt(files.at(-1));
const res = await call("schema_version");
// Before migration 0004 there was no version to ask for.
const live = res.ok ? Number(await res.json()) : res.status === 404 ? 3 : stop(`Couldn't read the live database version (${res.status}).`);
if (live < wanted) {
  stop(`Run these in the Supabase SQL Editor, in order, then re-run this job: ${files.filter((f) => parseInt(f) > live).join(", ")}`);
}
console.log(`Live database is at version ${live}. Ready to release.`);
