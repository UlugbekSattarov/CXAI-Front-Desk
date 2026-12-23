import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "../lib/auth";
import { supabase, SITE_ASSETS } from "../lib/supabase";
import { errorText } from "../lib/format";
import { welcomeOf, type Welcome } from "../lib/welcome";
import { shrinkImage } from "../lib/image";
import type { Site } from "../lib/types";
import WelcomeScreen from "../kiosk/WelcomeScreen";
import "../kiosk/kiosk.css";

const ZONES = ["America/St_Johns", "America/Halifax", "America/Toronto", "America/Winnipeg", "America/Regina", "America/Edmonton", "America/Vancouver"];

export default function Sites() {
  const { sites, site, allSites, chooseSite, refresh } = useAuth();
  const [adding, setAdding] = useState(false);
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Site</th><th>Address</th><th>Status</th><th /></tr></thead>
          <tbody>
            {sites.map((s) => (
              <tr key={s.id}>
                <td><strong>{s.name}</strong>{s.id === site?.id && <span className="tag">editing below</span>}</td>
                <td>{s.address}</td>
                <td>{s.active ? "Open" : <span className="muted">Closed</span>}</td>
                <td>{s.id !== site?.id && <button className="btn sm" onClick={() => chooseSite(s.id)}>Edit</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {allSites && (adding
        ? <NewSite onDone={async (id) => { setAdding(false); if (id) { await refresh(); chooseSite(id); } }} />
        : <div><button className="btn primary" onClick={() => setAdding(true)}>Create a site</button></div>)}
      {site && <SiteEditor key={site.id} site={site} />}
    </div>
  );
}

function NewSite({ onDone }: { onDone: (id: string | null) => void }) {
  const { sites, site } = useAuth();
  const [f, setF] = useState({ name: "", address: "", timezone: site?.timezone ?? "America/Toronto", copy: site?.id ?? "" });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function create(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { data, error } = await supabase.rpc("create_site", { p_name: f.name, p_address: f.address, p_timezone: f.timezone, p_copy_from: f.copy || null });
    setBusy(false);
    if (error) setErr(errorText(error));
    else onDone(data as string);
  }
  return (
    <form className="panel" style={{ display: "grid", gap: 12, maxWidth: 640 }} onSubmit={create}>
      <h2>Create a site</h2>
      <div className="two">
        <label className="field">Site name<input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
        <label className="field">Address<input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></label>
      </div>
      <div className="two">
        <label className="field">Time zone<ZoneSelect value={f.timezone} onChange={(timezone) => setF({ ...f, timezone })} /></label>
        <label className="field">Copy notices and welcome screen from
          <select value={f.copy} onChange={(e) => setF({ ...f, copy: e.target.value })}>
            <option value="">Start empty</option>
            {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
      </div>
      <p className="muted small" style={{ margin: 0 }}>Check any address in the copied notices. Then add the people visitors can see, and give a tablet account this site under Users.</p>
      <div className="row">
        <button className="btn primary" disabled={busy}>Create</button>
        <button type="button" className="btn" onClick={() => onDone(null)}>Cancel</button>
        {err && <span className="err">{err}</span>}
      </div>
    </form>
  );
}

function ZoneSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      {[...new Set([value, ...ZONES])].map((z) => <option key={z} value={z}>{z.replace("America/", "").replace(/_/g, " ")}</option>)}
    </select>
  );
}

function SiteEditor({ site }: { site: Site }) {
  const { refresh } = useAuth();
  const [f, setF] = useState({ name: site.name, address: site.address, timezone: site.timezone, id_required: site.id_required, active: site.active });
  const [w, setW] = useState<Welcome>(() => welcomeOf(site));
  const [file, setFile] = useState<{ blob: Blob; url: string } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const text = (k: "headline" | "subhead" | "message" | "signIn" | "signOut") => ({
    value: w[k],
    onChange: (e: { target: { value: string } }) => setW({ ...w, [k]: e.target.value }),
  });

  useEffect(() => () => {
    if (file) URL.revokeObjectURL(file.url);
  }, [file]);

  async function pick(picked: File | undefined) {
    if (!picked) return;
    try {
      const blob = await shrinkImage(picked, 1920);
      setFile({ blob, url: URL.createObjectURL(blob) });
      setMsg(null);
    } catch {
      setMsg({ ok: false, text: "That file isn't a picture this browser can open. Try a JPEG or PNG." });
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const old = site.welcome?.imagePath;
      let imagePath = w.imagePath;
      if (file && w.background === "image") {
        imagePath = `${site.id}/${crypto.randomUUID()}.jpg`;
        const { error } = await supabase.storage.from(SITE_ASSETS).upload(imagePath, file.blob, { contentType: "image/jpeg" });
        if (error) throw error;
      }
      const welcome = { ...w, imagePath };
      const { data, error } = await supabase.from("sites").update({ ...f, welcome }).eq("id", site.id).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("You don't have permission to change this site.");
      if (old && old !== imagePath) await supabase.storage.from(SITE_ASSETS).remove([old]);
      setW(welcome);
      setFile(null);
      setMsg({ ok: true, text: "Saved. The tablet picks it up after its next visitor, or within 10 minutes." });
      await refresh();
    } catch (err) {
      setMsg({ ok: false, text: errorText(err) });
    }
    setBusy(false);
  }

  const missingImage = w.background === "image" && !file && !w.imagePath;
  return (
    <form className="site-editor" onSubmit={save}>
      <div className="panel" style={{ display: "grid", gap: 12, alignContent: "start" }}>
        <h2>{site.name}</h2>
        <label className="field">Site name<input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
        <label className="field">Address<input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></label>
        <label className="field">Time zone<ZoneSelect value={f.timezone} onChange={(timezone) => setF({ ...f, timezone })} /></label>
        <label className="check"><input type="checkbox" checked={f.id_required} onChange={(e) => setF({ ...f, id_required: e.target.checked })} />Visitors must take a photo of their ID</label>
        <label className="check"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />Site is open (closed sites leave the site menu)</label>

        <h2 style={{ marginTop: 8 }}>Welcome screen</h2>
        <label className="field">Heading<input {...text("headline")} /></label>
        <label className="field">Second line<input {...text("subhead")} /></label>
        <label className="field">Message (optional)<textarea style={{ minHeight: 60 }} {...text("message")} /></label>
        <div className="two">
          <label className="field">Sign-in button<input {...text("signIn")} /></label>
          <label className="field">Sign-out button<input {...text("signOut")} /></label>
        </div>
        <div className="row" role="radiogroup" aria-label="Background">
          {([["plain", "White"], ["colour", "Colour"], ["image", "Picture"]] as const).map(([k, l]) => (
            <label key={k} className="check"><input type="radio" name="bg" checked={w.background === k} onChange={() => setW({ ...w, background: k })} />{l}</label>
          ))}
        </div>
        {w.background === "colour" && <label className="field">Background colour<input type="color" value={w.colour} onChange={(e) => setW({ ...w, colour: e.target.value })} /></label>}
        {w.background === "image" && <label className="field">Background picture<input type="file" accept="image/*" onChange={(e) => pick(e.target.files?.[0])} /></label>}
        <div className="row">
          <button className="btn dark" disabled={busy || missingImage}>{busy ? "Saving…" : "Save"}</button>
          {missingImage && <span className="muted small">Choose a picture first.</span>}
          {msg && <span className={msg.ok ? "ok" : "err"}>{msg.text}</span>}
        </div>
      </div>
      <div>
        <p className="muted small" style={{ margin: "0 0 8px" }}>Preview of the tablet</p>
        <Preview welcome={missingImage ? { ...w, background: "plain" } : w} siteName={f.name} imageUrl={file?.url} />
      </div>
    </form>
  );
}

function Preview({ welcome, siteName, imageUrl }: { welcome: Welcome; siteName: string; imageUrl?: string }) {
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(0.4);
  useEffect(() => {
    if (!box) return;
    const o = new ResizeObserver(() => setScale(box.clientWidth / 1280));
    o.observe(box);
    return () => o.disconnect();
  }, [box]);
  return (
    <div className="k-preview" ref={setBox} aria-hidden="true" inert>
      <div style={{ transform: `scale(${scale})` }}>
        <WelcomeScreen welcome={welcome} siteName={siteName} imageUrl={imageUrl} now={new Date()} />
      </div>
    </div>
  );
}
