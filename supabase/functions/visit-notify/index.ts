// Sends the arrival email to the host and a thank-you email with the signed
// notices (as a PDF) to the visitor. Called by the reception tablet after sign-in.
//
// Secrets (Supabase > Edge Functions > Secrets):
//   RESEND_API_KEY  API key from resend.com
//   EMAIL_FROM      e.g. "CXAI Front Desk <frontdesk@cxai.com>" (domain verified in Resend)
//   SITE_URL        e.g. "https://cxai-front-desk.pages.dev" (used for the logo)
import { createClient } from "npm:@supabase/supabase-js@2.120.0";
import { PDFDocument, StandardFonts, rgb } from "npm:pdf-lib@1.17.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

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
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const service = envKey("SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SECRET_KEYS");
    const resendKey = Deno.env.get("RESEND_API_KEY");
    const from = Deno.env.get("EMAIL_FROM") ?? "CXAI Front Desk <onboarding@resend.dev>";
    const siteUrl = Deno.env.get("SITE_URL") ?? "";
    if (!resendKey) return json({ skipped: "RESEND_API_KEY is not set" });

    // Only signed-in tablet or staff accounts may trigger emails.
    const caller = createClient(url, envKey("SUPABASE_ANON_KEY", "SUPABASE_PUBLISHABLE_KEYS"), {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: role } = await caller.rpc("my_role");
    if (!role) return json({ error: "Not allowed" }, 403);

    const { visit_id } = await req.json();
    const db = createClient(url, service);
    const { data: v, error } = await db.from("visits").select("*").eq("id", visit_id).single();
    if (error || !v) return json({ error: "Visit not found" }, 404);
    if (!v.signed_in_at || Date.now() - new Date(v.signed_in_at).getTime() > 30 * 60_000) {
      return json({ skipped: "Not a recent sign-in" });
    }
    const { data: site } = await db.from("sites").select("*").eq("id", v.site_id).single();
    const tz = site?.timezone ?? "America/Toronto";
    const when = new Date(v.signed_in_at).toLocaleString("en-CA", { timeZone: tz, dateStyle: "long", timeStyle: "short" });
    const results: Record<string, unknown> = {};

    const send = (payload: Record<string, unknown>) =>
      fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from, ...payload }),
      }).then(async (r) => ({ ok: r.ok, body: await r.text() }));

    const logo = siteUrl ? `<img src="${esc(siteUrl)}/logo.png" alt="NCRi / CXAi" height="40" style="margin-bottom:20px">` : "";
    const wrap = (inner: string) =>
      `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#14171c">${logo}${inner}<p style="color:#8a909a;font-size:12px;margin-top:32px">Sent by CXAI Front Desk, ${esc(site?.name ?? "")}</p></div>`;

    // 1. Host arrival email
    if (v.host_id && !v.host_notified_at) {
      const { data: host } = await db.from("hosts").select("*").eq("id", v.host_id).single();
      if (host?.email) {
        let photoAttachment: Record<string, string>[] = [];
        if (v.photo_path) {
          const { data: blob } = await db.storage.from("visit-files").download(v.photo_path);
          if (blob) photoAttachment = [{ filename: "visitor.jpg", content: b64(new Uint8Array(await blob.arrayBuffer())) }];
        }
        const r = await send({
          to: [host.email],
          subject: `${v.full_name} has arrived to see you`,
          html: wrap(
            `<h2 style="margin:0 0 8px">Your visitor has arrived</h2>
             <p><strong>${esc(v.full_name)}</strong>${v.company ? ` from ${esc(v.company)}` : ""} signed in at reception at ${esc(when)}.</p>
             ${v.car_registration ? `<p>Car registration: ${esc(v.car_registration)}</p>` : ""}
             <p>Please meet them at reception.</p>`,
          ),
          attachments: photoAttachment,
        });
        results.host = r.ok;
        if (r.ok) await db.from("visits").update({ host_notified_at: new Date().toISOString() }).eq("id", v.id);
        else results.host_error = r.body;
      }
    }

    // 2. Visitor thank-you email with the signed notices
    if (v.email && !v.visitor_emailed_at && Array.isArray(v.notices_accepted) && v.notices_accepted.length) {
      const ids = v.notices_accepted.map((n: { id: string }) => n.id);
      const { data: notices } = await db.from("notices").select("*").in("id", ids).order("sort_order");
      let signature: Uint8Array | null = null;
      if (v.signature_path) {
        const { data: blob } = await db.storage.from("visit-files").download(v.signature_path);
        if (blob) signature = new Uint8Array(await blob.arrayBuffer());
      }
      let logoBytes: Uint8Array | null = null;
      if (siteUrl) {
        try {
          const r = await fetch(`${siteUrl}/logo.png`);
          if (r.ok) logoBytes = new Uint8Array(await r.arrayBuffer());
        } catch { /* logo is optional */ }
      }
      const pdf = await noticesPdf({ visit: v, siteName: site?.name ?? "", when, notices: notices ?? [], signature, logo: logoBytes });
      const r = await send({
        to: [v.email],
        subject: `Thank you for visiting ${site?.name ?? "CXAI"}`,
        html: wrap(
          `<h2 style="margin:0 0 8px">Thank you for visiting</h2>
           <p>Dear ${esc(v.full_name.split(" ")[0])}, please find attached the documents you agreed to when signing in today at ${esc(site?.name ?? "CXAI")}.</p>
           <p style="background:#f3f4f6;padding:12px;border-radius:8px">Signed in ${esc(when)}</p>`,
        ),
        attachments: [{ filename: "signed-notices.pdf", content: b64(pdf) }],
      });
      results.visitor = r.ok;
      if (r.ok) await db.from("visits").update({ visitor_emailed_at: new Date().toISOString() }).eq("id", v.id);
      else results.visitor_error = r.body;
    }

    return json(results);
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});

function b64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function noticesPdf(o: {
  visit: { full_name: string; company: string; email: string };
  siteName: string;
  when: string;
  notices: { title: string; body: string; requires_signature: boolean }[];
  signature: Uint8Array | null;
  logo: Uint8Array | null;
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 595, H = 842, M = 56, size = 10.5, lh = 15;
  let page = doc.addPage([W, H]);
  let y = H - M;

  const ensure = (need: number) => {
    if (y - need < M) {
      page = doc.addPage([W, H]);
      y = H - M;
    }
  };
  // The built-in PDF font only covers Western European letters, so swap anything else.
  const clean = (t: string) =>
    t.replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, "-")
      .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, "?");
  const write = (text: string, f = font, s = size, color = rgb(0.08, 0.09, 0.11)) => {
    for (const para of clean(text).replace(/\r/g, "").split("\n")) {
      const words = para.split(/\s+/).filter(Boolean);
      if (!words.length) { y -= lh * 0.6; continue; }
      let line = "";
      for (const w of words) {
        const next = line ? `${line} ${w}` : w;
        if (f.widthOfTextAtSize(next, s) > W - 2 * M) {
          ensure(lh); page.drawText(line, { x: M, y, size: s, font: f, color }); y -= lh; line = w;
        } else line = next;
      }
      ensure(lh); page.drawText(line, { x: M, y, size: s, font: f, color }); y -= lh;
    }
  };

  if (o.logo) {
    try {
      const img = await doc.embedPng(o.logo);
      const h = 34, w = (img.width / img.height) * h;
      page.drawImage(img, { x: M, y: y - h, width: w, height: h });
      y -= h + 24;
    } catch { /* skip logo */ }
  }
  write("Visitor sign-in record", bold, 16); y -= 6;
  write(`${o.visit.full_name}${o.visit.company ? `, ${o.visit.company}` : ""}`);
  write(`${o.siteName} · signed in ${o.when}`, font, size, rgb(0.37, 0.4, 0.45));
  y -= 14;
  for (const n of o.notices) {
    ensure(40);
    write(n.title, bold, 12.5); y -= 4;
    write(n.body); y -= 12;
  }
  if (o.signature) {
    try {
      const img = await doc.embedPng(o.signature);
      const w = 220, h = (img.height / img.width) * w;
      ensure(h + 40);
      page.drawImage(img, { x: M, y: y - h, width: w, height: h });
      y -= h + 4;
      page.drawLine({ start: { x: M, y }, end: { x: M + w, y }, thickness: 0.8, color: rgb(0.5, 0.5, 0.5) });
      y -= 14;
      write(`Signed by ${o.visit.full_name}, ${o.when}`, font, 9.5, rgb(0.37, 0.4, 0.45));
    } catch { /* skip signature */ }
  }
  return await doc.save();
}
