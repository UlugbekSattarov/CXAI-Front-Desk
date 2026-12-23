// Runs the real migrations on a plain Postgres and checks the security rules.
// Needs TEST_DATABASE_URL, e.g. postgres://postgres:postgres@localhost:5432/postgres
import { readFileSync, readdirSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import pg from "pg";

const base = process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/postgres";
const name = `frontdesk_test_${process.pid}`;
const url = new URL(base);
url.pathname = `/${name}`;

let root: pg.Client;
let db: pg.Client;
const ids: Record<string, string> = {};

async function one<T = any>(sql: string, args: unknown[] = []): Promise<T> {
  return (await db.query(sql, args)).rows[0];
}
/** Run a query the way the website does: as a logged-in user, or nobody. */
async function as(who: string | null, sql: string, args: unknown[] = []): Promise<any[]> {
  await db.query("savepoint s");
  try {
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [who ? ids[who] : ""]);
    await db.query(`set local role ${who ? "authenticated" : "anon"}`);
    return (await db.query(sql, args)).rows;
  } catch (e) {
    await db.query("rollback to savepoint s");
    throw e;
  } finally {
    await db.query("reset role");
    await db.query("select set_config('request.jwt.claim.sub', '', true)");
  }
}
async function user(key: string, role: string, site: string, group?: { permissions: string[]; all_sites?: boolean }) {
  ids[key] = (await one("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", [`${key}@cxai.test`, { role }])).id;
  let groupId = null;
  if (group) {
    groupId = (await one("insert into user_groups (name, permissions, all_sites) values ($1, $2, $3) returning id", [key, group.permissions, !!group.all_sites])).id;
  }
  await db.query("update profiles set site_id = $2, group_id = $3 where id = $1", [ids[key], ids[site], groupId]);
}
async function visit(v: Record<string, unknown>): Promise<string> {
  const row = { site_id: ids.hq, full_name: "Jane Smith", status: "signed_out", signed_in_at: "2026-01-05T15:00:00Z", ...v };
  const k = Object.keys(row);
  return (await one(`insert into visits (${k}) values (${k.map((_, i) => `$${i + 1}`)}) returning id`, Object.values(row))).id;
}
const signIn = (who: string | null, o: Record<string, unknown>) => {
  const p = {
    p_id: crypto.randomUUID(), p_expected_id: null, p_full_name: "Jane Smith", p_company: "Acme", p_email: "", p_host_id: null,
    p_car_registration: "", p_photo_path: null, p_id_photo_path: null, p_signature_path: null, p_notices: "[]", ...o,
  };
  const k = Object.keys(p);
  return as(who, `select kiosk_sign_in(${k.map((x, i) => `${x} => $${i + 1}`)}) as id`, Object.values(p)).then((r) => r[0].id as string);
};

beforeAll(async () => {
  root = new pg.Client({ connectionString: base });
  await root.connect();
  await root.query(`create database ${name}`);
  db = new pg.Client({ connectionString: url.href });
  await db.connect();
  const dir = new URL("../migrations/", import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  await db.query(readFileSync(new URL("./supabase_stub.sql", import.meta.url), "utf8"));
  for (const f of files) {
    await db.query(readFileSync(new URL(f, dir), "utf8"));
    if (f.startsWith("0001")) await db.query(readFileSync(new URL("../seed.sql", import.meta.url), "utf8"));
  }
}, 60_000);
afterAll(async () => {
  await db?.end();
  await root?.query(`drop database if exists ${name}`);
  await root?.end();
});

beforeEach(async () => {
  await db.query("begin");
  ids.hq = (await one("select id from sites")).id;
  ids.branch = (await one("insert into sites (name, created_at) values ('Branch', now() + interval '1 hour') returning id")).id;
  await user("admin", "admin", "hq");
  await user("reception", "reception", "hq");
  await user("tablet", "kiosk", "hq");
  return async () => {
    await db.query("rollback");
  };
});

describe("without logging in", () => {
  it.each([
    "select * from kiosk_signed_in('jane')",
    "select * from kiosk_find_people('jane smith')",
    "select * from kiosk_find_expected('jane')",
    "select * from kiosk_hosts()",
    "select * from kiosk_notices()",
    "select kiosk_sign_out(gen_random_uuid())",
    "select anonymise_visit(gen_random_uuid())",
    "select create_site('x', '', 'UTC')",
    "select * from visits",
  ])("refuses: %s", async (sql) => {
    await expect(as(null, sql)).rejects.toThrow(/permission denied/);
  });
  it("cannot sign anyone in", async () => {
    await expect(signIn(null, {})).rejects.toThrow(/permission denied/);
  });
  it("still answers the keep-awake ping and the version check", async () => {
    expect(await as(null, "select id from sites")).toEqual([]);
    const latest = Math.max(...readdirSync(new URL("../migrations/", import.meta.url)).map((f) => parseInt(f)));
    expect((await as(null, "select schema_version() v"))[0].v).toBe(latest);
  });
  it("refuses a blocked account", async () => {
    await db.query("update profiles set active = false where id = $1", [ids.tablet]);
    await expect(as("tablet", "select * from kiosk_hosts()")).rejects.toThrow(/not set up/);
  });
});

describe("Are you this person?", () => {
  it("finds a past visitor by exact full name, with a masked email", async () => {
    await visit({ email: "jane@acme.com", company: "Acme" });
    const rows = await as("tablet", "select * from kiosk_find_people('  jane   SMITH ')");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "returning", company: "Acme", email_hint: "j***@acme.com" });
    expect(JSON.stringify(rows)).not.toContain("jane@acme.com");
  });
  it("does not let people browse past visitors by part of a name", async () => {
    await visit({});
    await visit({ full_name: "Madonna" });
    expect(await as("tablet", "select * from kiosk_find_people('jane')")).toEqual([]);
    expect(await as("tablet", "select * from kiosk_find_people('jane smi')")).toEqual([]);
    expect(await as("tablet", "select * from kiosk_find_people('madonna')")).toEqual([]);
  });
  it("shows one row per person and keeps namesakes apart", async () => {
    await visit({ email: "jane@acme.com" });
    await visit({ email: "JANE@acme.com", signed_in_at: "2026-02-05T15:00:00Z" });
    await visit({ email: "js@other.com" });
    expect(await as("tablet", "select * from kiosk_find_people('jane smith')")).toHaveLength(2);
  });
  it("leaves out anonymised visitors", async () => {
    await visit({ anonymised_at: "2026-01-06T00:00:00Z" });
    expect(await as("tablet", "select * from kiosk_find_people('jane smith')")).toEqual([]);
  });
  it("offers today's pre-registration first, without repeating the same person", async () => {
    await visit({ email: "jane@acme.com" });
    await visit({ email: "jane@acme.com", status: "expected", signed_in_at: null, expected_at: new Date().toISOString() });
    const rows = await as("tablet", "select * from kiosk_find_people('jane smith')");
    expect(rows.map((r) => r.kind)).toEqual(["expected"]);
  });
  it("fills in the email on file, but only for the same name", async () => {
    const known = await visit({ email: "jane@acme.com" });
    const a = await signIn("tablet", { p_known_id: known });
    expect((await one("select email from visits where id = $1", [a])).email).toBe("jane@acme.com");
    const b = await signIn("tablet", { p_known_id: known, p_full_name: "Someone Else" });
    expect((await one("select email from visits where id = $1", [b])).email).toBe("");
  });
  it("turns a pre-registration into the visit, for tablets and reception staff", async () => {
    for (const who of ["tablet", "reception"]) {
      const id = await visit({ full_name: "Jan Smith", status: "expected", signed_in_at: null, expected_at: new Date().toISOString() });
      expect(await signIn(who, { p_expected_id: id, p_id_check: "mismatch", p_id_name: "JANET SMYTHE" })).toBe(id);
      expect(await one("select status, full_name, id_check from visits where id = $1", [id])).toEqual({ status: "signed_in", full_name: "Jane Smith", id_check: "mismatch" });
    }
  });
  it("still accepts the call an older reception screen makes", async () => {
    expect(await signIn("tablet", { p_email: "a@b.c" })).toBeTruthy();
  });
});

describe("ID checks", () => {
  it("lets reception confirm an ID and records who did", async () => {
    const id = await visit({ id_check: "mismatch" });
    await as("reception", "update visits set id_check = 'verified', id_checked_by = $2 where id = $1", [id, ids.admin]);
    const v = await one("select * from visits where id = $1", [id]);
    expect(v.id_check).toBe("verified");
    expect(v.id_checked_by).toBe(ids.reception);
    expect(v.id_checked_at).toBeTruthy();
  });
  it("refuses it without the permission, and never lets staff fake a tablet result", async () => {
    await user("greeter", "reception", "hq", { permissions: ["visits.view", "visits.manage"] });
    const id = await visit({ id_check: "mismatch" });
    await expect(as("greeter", "update visits set id_check = 'verified' where id = $1", [id])).rejects.toThrow(/check IDs/);
    await expect(as("reception", "update visits set id_check = 'match' where id = $1", [id])).rejects.toThrow(/confirmed or rejected/);
  });
  it("hides ID photos, but not visitor photos, without the permission", async () => {
    await user("greeter", "reception", "hq", { permissions: ["visits.view"] });
    await visit({ photo_path: "a/photo.jpg", id_photo_path: "a/id.jpg" });
    await db.query("insert into storage.objects (bucket_id, name) values ('visit-files', 'a/photo.jpg'), ('visit-files', 'a/id.jpg')");
    const seen = async (w: string) => (await as(w, "select name from storage.objects order by name")).map((r) => r.name);
    expect(await seen("greeter")).toEqual(["a/photo.jpg"]);
    expect(await seen("reception")).toEqual(["a/id.jpg", "a/photo.jpg"]);
    expect(await seen("tablet")).toEqual([]);
  });
});

describe("visitor photos", () => {
  // Without "returning", like a plain upload. Replacing a file would also need the right to read it.
  const upload = (who: string | null, name: string) => as(who, "insert into storage.objects (bucket_id, name) values ('visit-files', $1)", [name]);
  it.each(["tablet", "reception", "admin"])("can be uploaded by: %s", async (who) => {
    await upload(who, "new/photo.jpg");
  });
  it("can't be uploaded without logging in", async () => {
    await expect(upload(null, "new/photo.jpg")).rejects.toThrow(/row-level security/);
  });
});

describe("groups and sites", () => {
  it("keeps reception's old rights: sign out yes, edit or delete no", async () => {
    const id = await visit({ status: "signed_in" });
    await as("reception", "update visits set status = 'signed_out', signed_out_at = now() where id = $1", [id]);
    await expect(as("reception", "update visits set full_name = 'X' where id = $1", [id])).rejects.toThrow(/permission to edit/);
    expect(await as("reception", "delete from visits where id = $1 returning id", [id])).toEqual([]);
    expect(await as("reception", "select * from audit_log")).toEqual([]);
  });
  it("shows staff only their own site unless the group covers all sites", async () => {
    await visit({});
    await visit({ site_id: ids.branch });
    await user("branchstaff", "reception", "branch");
    await user("roaming", "reception", "hq", { permissions: ["visits.view"], all_sites: true });
    expect(await as("branchstaff", "select site_id from visits")).toEqual([{ site_id: ids.branch }]);
    expect(await as("branchstaff", "select id from sites")).toEqual([{ id: ids.branch }]);
    expect(await as("roaming", "select id from visits")).toHaveLength(2);
    expect(await as("admin", "select id from visits")).toHaveLength(2);
  });
  it("lets a pre-register-only group add expected visitors and nothing else", async () => {
    await user("host", "reception", "hq", { permissions: ["visits.view", "visits.preregister"] });
    await as("host", "insert into visits (site_id, status, full_name, expected_at) values ($1, 'expected', 'A B', now())", [ids.hq]);
    await expect(as("host", "insert into visits (site_id, status, full_name, signed_in_at) values ($1, 'signed_in', 'A B', now())", [ids.hq])).rejects.toThrow(/row-level security/);
    await expect(as("host", "update visits set status = 'signed_in' where status = 'expected'")).rejects.toThrow(/row-level security/);
    await expect(as("host", "select * from kiosk_hosts()")).rejects.toThrow(/not set up/);
  });
  it("lets only administrators change groups and users", async () => {
    await expect(as("reception", "insert into user_groups (name, permissions) values ('x', '{visits.delete}')")).rejects.toThrow(/row-level security/);
    expect(await as("reception", "update user_groups set permissions = '{visits.delete}' returning id")).toEqual([]);
    expect(await as("reception", "update profiles set role = 'admin' where id = $1 returning id", [ids.reception])).toEqual([]);
    expect(await as("admin", "delete from user_groups where is_default returning id")).toEqual([]);
    await as("admin", "insert into user_groups (name, permissions) values ('Security', '{visits.view}')");
  });
  it("creates a site with a copy of the notices, but not the other site's picture", async () => {
    await db.query("update sites set welcome = $2 where id = $1", [ids.hq, { headline: "Hi", imagePath: "hq/a.jpg" }]);
    await expect(as("reception", "select create_site('T', '', 'America/Toronto')")).rejects.toThrow(/permission/);
    const [{ id }] = await as("admin", "select create_site('Toronto', '1 King St', 'America/Toronto', $1) id", [ids.hq]);
    expect((await one("select welcome from sites where id = $1", [id])).welcome).toEqual({ headline: "Hi" });
    expect((await one("select count(*)::int n from notices where site_id = $1", [id])).n).toBe(2);
  });
  it("anonymises only with the delete permission, and never a protected visit", async () => {
    await user("privacy", "reception", "hq", { permissions: ["visits.view", "visits.delete"] });
    const id = await visit({ email: "jane@acme.com", id_name: "JANE SMITH" });
    await expect(as("reception", "select anonymise_visit($1)", [id])).rejects.toThrow(/permission/);
    await as("privacy", "select anonymise_visit($1)", [id]);
    expect(await one("select full_name, email, id_name from visits where id = $1", [id])).toEqual({ full_name: "Anonymised visitor", email: "", id_name: "" });
    const p = await visit({ protected: true });
    await expect(as("privacy", "select anonymise_visit($1)", [p])).rejects.toThrow(/protected/);
  });
});
