// Lets an administrator invite a dashboard user or create a reception tablet account.
import { createClient } from "npm:@supabase/supabase-js@2.120.0";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

// Newer Supabase projects may only provide the new-style keys, so fall back to them.
function envKey(legacy: string, list: string): string {
  const v = Deno.env.get(legacy);
  if (v) return v;
  try {
    const keys = JSON.parse(Deno.env.get(list) ?? "{}") as Record<string, string>;
    return keys.default ?? Object.values(keys)[0] ?? "";
  } catch {
    return "";
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = Deno.env.get("SUPABASE_URL")!;
  const caller = createClient(url, envKey("SUPABASE_ANON_KEY", "SUPABASE_PUBLISHABLE_KEYS"), {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: role } = await caller.rpc("my_role");
  if (role !== "admin") return json({ error: "Only an administrator can invite users." }, 403);

  const { email, full_name, role: newRole, redirect_to } = await req.json();
  if (!email || !["admin", "reception", "kiosk"].includes(newRole)) return json({ error: "Email and role are required." }, 400);

  const admin = createClient(url, envKey("SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SECRET_KEYS"));
  const { data, error } = await admin.auth.admin.inviteUserByEmail(String(email).trim(), {
    data: { full_name: full_name ?? "", role: newRole },
    redirectTo: redirect_to,
  });
  if (error) return json({ error: error.message }, 400);
  // The new-user trigger reads the role from the invite, but set it again in case the user already existed.
  await admin.from("profiles").update({ role: newRole, full_name: full_name ?? "" }).eq("id", data.user.id);
  return json({ ok: true });
});
