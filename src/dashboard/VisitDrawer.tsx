import { useEffect, useState } from "react";
import { useAuth } from "../lib/auth";
import { supabase, signedUrl, BUCKET } from "../lib/supabase";
import { STATUS_LABEL, type Host, type Visit } from "../lib/types";
import { badgePng, printBadge as printOnLabelPrinter, printBadgeInBrowser, type BadgeInfo } from "../lib/badge";
import { dateTime, duration, errorText, fromDateTimeInput, toDateTimeInput } from "../lib/format";

export default function VisitDrawer({ visit: v, hosts, onClose }: { visit: Visit; hosts: Host[]; onClose: () => void }) {
  const { profile, site } = useAuth();
  const admin = profile?.role === "admin";
  const [form, setForm] = useState(() => toForm(v));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirm, setConfirm] = useState<"delete" | "anonymise" | null>(null);
  const [files, setFiles] = useState<{ photo: string | null; id: string | null; sig: string | null }>({ photo: null, id: null, sig: null });

  useEffect(() => {
    setForm(toForm(v));
    // Only reset the form when a different visit opens, not on every live update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v.id]);

  useEffect(() => {
    Promise.all([signedUrl(v.photo_path), signedUrl(v.id_photo_path), signedUrl(v.signature_path)]).then(([photo, id, sig]) =>
      setFiles({ photo, id, sig }),
    );
  }, [v.photo_path, v.id_photo_path, v.signature_path]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  async function run(label: string, fn: () => PromiseLike<{ error: unknown }>) {
    setMsg(null);
    const { error } = await fn();
    setMsg(error ? { ok: false, text: `Couldn't ${label}: ${errorText(error)}` } : { ok: true, text: "Saved." });
    return !error;
  }

  const now = () => new Date().toISOString();
  const signOut = () => run("sign out", () => supabase.from("visits").update({ status: "signed_out", signed_out_at: now() }).eq("id", v.id));
  const signIn = () => run("sign in", () => supabase.from("visits").update({ status: "signed_in", signed_in_at: now() }).eq("id", v.id));
  const cancel = () => run("cancel", () => supabase.from("visits").update({ status: "cancelled" }).eq("id", v.id));

  async function save() {
    const inAt = fromDateTimeInput(form.inAt);
    const outAt = fromDateTimeInput(form.outAt);
    if (inAt && outAt && outAt < inAt) return setMsg({ ok: false, text: "Sign-out can't be before sign-in." });
    const patch: Partial<Visit> = { notes: form.notes, host_id: form.hostId || null };
    if (admin) {
      Object.assign(patch, { times_locked: form.locked, protected: form.protected });
      if (!v.anonymised_at) Object.assign(patch, { full_name: form.name.trim() || v.full_name, company: form.company, email: form.email, car_registration: form.car });
      if (!v.times_locked) {
        Object.assign(patch, { signed_in_at: inAt, signed_out_at: outAt });
        if (outAt && v.status === "signed_in") patch.status = "signed_out";
      }
    }
    await run("save", () => supabase.from("visits").update(patch).eq("id", v.id));
  }

  async function anonymise() {
    const paths = [v.photo_path, v.id_photo_path, v.signature_path].filter(Boolean) as string[];
    if (paths.length) await supabase.storage.from(BUCKET).remove(paths);
    if (await run("anonymise", () => supabase.rpc("anonymise_visit", { p_id: v.id }))) setConfirm(null);
  }

  async function remove() {
    const paths = [v.photo_path, v.id_photo_path, v.signature_path].filter(Boolean) as string[];
    const ok = await run("delete", () => supabase.from("visits").delete().eq("id", v.id));
    if (ok) {
      if (paths.length) await supabase.storage.from(BUCKET).remove(paths);
      onClose();
    }
  }

  const host = hosts.find((h) => h.id === v.host_id);

  async function printBadge() {
    setMsg(null);
    try {
      const info: BadgeInfo = {
        visitId: v.id,
        fullName: v.full_name,
        company: v.company,
        hostName: host?.full_name,
        siteName: site?.name,
        signedInAt: new Date(v.signed_in_at ?? Date.now()),
        photoUrl: files.photo,
      };
      if (await printOnLabelPrinter(info)) setMsg({ ok: true, text: "Badge sent to the printer." });
      else printBadgeInBrowser(await badgePng(info));
    } catch (e) {
      setMsg({ ok: false, text: `Couldn't make the badge: ${errorText(e)}` });
    }
  }
  const lockedTimes = v.times_locked || !admin;

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-label={`Visit by ${v.full_name}`}>
        <div className="row">
          <span className={`badge ${v.status}`}>{STATUS_LABEL[v.status]}</span>
          <span className="grow" />
          <button className="btn sm" onClick={onClose}>Close</button>
        </div>
        <h2 style={{ marginTop: 12 }}>{v.full_name}</h2>
        <p className="muted" style={{ margin: "2px 0 0" }}>
          {[v.company, host && `visiting ${host.full_name}`].filter(Boolean).join(" · ")}
        </p>

        <div className="row" style={{ marginTop: 14 }}>
          {v.status === "signed_in" && <button className="btn primary" onClick={signOut}>Sign out now</button>}
          {v.status === "expected" && <button className="btn primary" onClick={signIn}>Sign in now</button>}
          {v.status === "expected" && <button className="btn" onClick={cancel}>Cancel visit</button>}
          {v.status === "signed_in" && !v.anonymised_at && <button className="btn" onClick={printBadge}>Print badge</button>}
        </div>

        <section>
          <div className="two small">
            <div><span className="muted">Signed in</span><br />{dateTime(v.signed_in_at) || "—"}</div>
            <div><span className="muted">Signed out</span><br />{dateTime(v.signed_out_at) || "—"}</div>
            {v.expected_at && <div><span className="muted">Expected</span><br />{dateTime(v.expected_at)}</div>}
            {v.signed_in_at && <div><span className="muted">Time on site</span><br />{duration(v.signed_in_at, v.signed_out_at)}</div>}
            {v.email && <div><span className="muted">Email</span><br />{v.email}</div>}
            {v.car_registration && <div><span className="muted">Car</span><br />{v.car_registration}</div>}
          </div>
          {(files.photo || files.id || files.sig) && (
            <div className="photos">
              {files.photo && <figure><img src={files.photo} alt="Visitor" />Photo</figure>}
              {files.id && <figure><a href={files.id} target="_blank" rel="noreferrer"><img src={files.id} alt="Photo ID" /></a>Photo ID</figure>}
              {files.sig && <figure><img src={files.sig} alt="Signature" className="sig" />Signature</figure>}
            </div>
          )}
          {v.notices_accepted.length > 0 && (
            <p className="small muted" style={{ margin: 0 }}>
              Accepted: {v.notices_accepted.map((n) => n.title).join(", ")}
              {v.visitor_emailed_at && " · copy emailed to the visitor"}
              {v.host_notified_at && " · host notified"}
            </p>
          )}
        </section>

        <section>
          <h3 style={{ margin: 0, fontSize: 15 }}>{admin ? "Edit visit" : "Notes"}</h3>
          {admin && (
            <>
              <label className="field">Name<input id="v-name" value={form.name} disabled={!!v.anonymised_at} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
              <div className="two">
                <label className="field">Company<input id="v-company" value={form.company} disabled={!!v.anonymised_at} onChange={(e) => setForm({ ...form, company: e.target.value })} /></label>
                <label className="field">Email<input id="v-email" type="email" value={form.email} disabled={!!v.anonymised_at} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
              </div>
              <div className="two">
                <label className="field">Visiting
                  <select id="v-host" value={form.hostId} onChange={(e) => setForm({ ...form, hostId: e.target.value })}>
                    <option value="">Nobody chosen</option>
                    {hosts.map((h) => <option key={h.id} value={h.id}>{h.full_name}</option>)}
                  </select>
                </label>
                <label className="field">Car registration<input id="v-car" value={form.car} disabled={!!v.anonymised_at} onChange={(e) => setForm({ ...form, car: e.target.value })} /></label>
              </div>
              <div className="two">
                <label className="field">Signed in<input id="v-in" type="datetime-local" value={form.inAt} disabled={lockedTimes} onChange={(e) => setForm({ ...form, inAt: e.target.value })} /></label>
                <label className="field">Signed out<input id="v-out" type="datetime-local" value={form.outAt} disabled={lockedTimes} onChange={(e) => setForm({ ...form, outAt: e.target.value })} /></label>
              </div>
              {v.times_locked && <p className="small muted" style={{ margin: 0 }}>Times are locked. Untick the box below and save to edit them.</p>}
            </>
          )}
          <label className="field">Notes<textarea id="v-notes" placeholder="Badge number, parking spot, anything reception should know" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
          {admin && (
            <>
              <label className="check"><input type="checkbox" checked={form.locked} onChange={(e) => setForm({ ...form, locked: e.target.checked })} />Lock sign-in and sign-out times</label>
              <label className="check"><input type="checkbox" checked={form.protected} onChange={(e) => setForm({ ...form, protected: e.target.checked })} />Protect this record from deletion and anonymising</label>
            </>
          )}
          <div className="row">
            <button className="btn dark" onClick={save}>Save changes</button>
            {msg && <span className={msg.ok ? "ok" : "err"}>{msg.text}</span>}
          </div>
        </section>

        {admin && (
          <section>
            <div className="row">
              <button className="btn" disabled={v.protected || !!v.anonymised_at} onClick={() => setConfirm("anonymise")}>Anonymise</button>
              <button className="btn danger" disabled={v.protected} onClick={() => setConfirm("delete")}>Delete</button>
              {v.protected && <span className="muted small">Protected records can't be deleted or anonymised.</span>}
            </div>
            {confirm && (
              <div className="confirm">
                <p style={{ marginTop: 0 }}>
                  {confirm === "delete"
                    ? "Delete this visit and its photos for good? This can't be undone."
                    : "Remove this visitor's name, company, email, car, notes, photos and signature? The visit times stay. This can't be undone."}
                </p>
                <div className="row">
                  <button className="btn danger" onClick={confirm === "delete" ? remove : anonymise}>Yes, {confirm}</button>
                  <button className="btn" onClick={() => setConfirm(null)}>Keep it</button>
                </div>
              </div>
            )}
          </section>
        )}
      </aside>
    </>
  );
}

function toForm(v: Visit) {
  return {
    name: v.full_name,
    company: v.company,
    email: v.email,
    car: v.car_registration,
    hostId: v.host_id ?? "",
    inAt: toDateTimeInput(v.signed_in_at),
    outAt: toDateTimeInput(v.signed_out_at),
    notes: v.notes,
    locked: v.times_locked,
    protected: v.protected,
  };
}
