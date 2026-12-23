import type { Page, Route } from "@playwright/test";

/**
 * Stands in for Supabase in the browser tests. The real security rules are
 * tested against a real Postgres in supabase/tests.
 */
export const HQ = { id: "00000000-0000-4000-8000-000000000001", name: "Mississauga", address: "", timezone: "America/Toronto", welcome: {}, id_required: false, active: true };
export const TORONTO = { ...HQ, id: "00000000-0000-4000-8000-000000000002", name: "Toronto" };
export const HOST = { id: "00000000-0000-4000-8000-0000000000a1", site_id: HQ.id, full_name: "Sam Host", job_title: "", email: "sam@cxai.test", active: true };
export const RECEPTION = { id: "g1", name: "Reception", description: "", permissions: ["visits.view", "visits.manage", "visits.preregister", "visits.id"], all_sites: false, is_default: true };
const USER = "00000000-0000-4000-8000-0000000000ff";

export interface Fake {
  role: "admin" | "reception" | "kiosk";
  sites?: object[];
  groups?: object[];
  visits?: Record<string, unknown>[];
  people?: object[];
  /** Makes the first sign-in attempt fail. */
  failSignInOnce?: boolean;
  notices?: object[];
}
export interface Call { method: string; path: string; query: URLSearchParams; body: any }

export async function backend(page: Page, fake: Fake): Promise<Call[]> {
  const calls: Call[] = [];
  const user = { id: USER, aud: "authenticated", role: "authenticated", email: "someone@cxai.test", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const profile = { id: USER, email: user.email, full_name: "Test Person", role: fake.role, site_id: HQ.id, group_id: null, active: true, created_at: user.created_at };
  const tables: Record<string, object[]> = {
    profiles: [profile], sites: fake.sites ?? [HQ], user_groups: fake.groups ?? [RECEPTION], hosts: [HOST],
    visits: fake.visits ?? [], notices: fake.notices ?? [], audit_log: [],
  };
  const rpc: Record<string, unknown> = {
    kiosk_hosts: [HOST], kiosk_notices: fake.notices ?? [], kiosk_find_people: fake.people ?? [],
    kiosk_sign_in: "00000000-0000-4000-8000-0000000000b1", create_site: TORONTO.id,
  };

  // A login that hasn't expired, stored the way supabase-js keeps it.
  const token = `${btoa('{"alg":"none"}')}.${btoa(JSON.stringify({ sub: USER, exp: 4102444800 }))}.x`;
  await page.addInitScript(([t, u]) => {
    localStorage.setItem("sb-echfxtvmtxxhfutvtgui-auth-token", JSON.stringify({ access_token: t, refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user: u }));
  }, [token, user] as const);

  await page.routeWebSocket(/supabase\.co/, () => {});
  await page.route(/supabase\.co/, async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 200, headers: cors });
    let body: any = null;
    try { body = req.postDataJSON(); } catch { /* a file upload */ }
    calls.push({ method: req.method(), path: url.pathname, query: url.searchParams, body });
    const json = (data: unknown) => route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify(data) });
    const name = url.pathname.split("/").pop()!;
    if (name === "kiosk_sign_in" && fake.failSignInOnce) {
      fake.failSignInOnce = false;
      return route.fulfill({ status: 500, headers: cors, contentType: "application/json", body: '{"message":"try later"}' });
    }
    // Storage refuses to replace files for accounts that can't read them.
    if (url.pathname.includes("/storage/v1/object/visit-files/") && req.headers()["x-upsert"] === "true" && fake.role !== "admin") {
      return route.fulfill({ status: 403, headers: cors, contentType: "application/json", body: '{"message":"new row violates row-level security policy"}' });
    }
    if (url.pathname.includes("/rest/v1/rpc/")) return json(rpc[name] ?? null);
    if (url.pathname.includes("/rest/v1/")) {
      const eq = url.searchParams.get("site_id") ?? url.searchParams.get("id");
      const key = url.searchParams.has("site_id") ? "site_id" : "id";
      const rows = (tables[name] ?? []).filter((r: any) => !eq || eq === `eq.${r[key]}`);
      if (req.method() !== "GET") rows.forEach((r) => Object.assign(r, body));
      return json(req.headers()["accept"]?.includes("pgrst.object") ? rows[0] : rows);
    }
    if (url.pathname.includes("/auth/v1/token")) return json({ access_token: token, refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user });
    if (url.pathname.includes("/auth/v1/user")) return json(user);
    return json({ Key: "ok", signedURL: "/x" });
  });
  return calls;
}
export const called = (calls: Call[], end: string) => calls.filter((c) => c.path.endsWith(end));
