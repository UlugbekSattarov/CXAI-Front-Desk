import { useState, type FormEvent } from "react";
import { useAuth } from "../lib/auth";
import { supabase } from "../lib/supabase";
import type { Host } from "../lib/types";
import { errorText, fromDateTimeInput, toDateTimeInput } from "../lib/format";

/** Reception signs a visitor in by hand, or pre-registers someone expected later. */
export default function NewVisit({ hosts, mode, onClose }: { hosts: Host[]; mode: "sign-in" | "pre-register"; onClose: () => void }) {
  const { site, session } = useAuth();
  const nextHour = new Date();
  nextHour.setMinutes(0, 0, 0);
  nextHour.setHours(nextHour.getHours() + 1);
  const [f, setF] = useState({ name: "", company: "", email: "", hostId: "", car: "", notes: "", when: toDateTimeInput(nextHour.toISOString()) });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pre = mode === "pre-register";

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!site) return;
    setBusy(true);
    const { error } = await supabase.from("visits").insert({
      site_id: site.id,
      status: pre ? "expected" : "signed_in",
      full_name: f.name.trim(),
      company: f.company.trim(),
      email: f.email.trim(),
      host_id: f.hostId || null,
      car_registration: f.car.trim().toUpperCase(),
      notes: f.notes,
      expected_at: pre ? fromDateTimeInput(f.when) : null,
      signed_in_at: pre ? null : new Date().toISOString(),
      source: pre ? "preregistration" : "dashboard",
      created_by: session?.user.id,
    });
    setBusy(false);
    if (error) setErr(errorText(error));
    else onClose();
  }

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-label={pre ? "Pre-register a visitor" : "Sign a visitor in"}>
        <div className="row">
          <h2 className="grow">{pre ? "Pre-register a visitor" : "Sign a visitor in"}</h2>
          <button className="btn sm" onClick={onClose}>Close</button>
        </div>
        <p className="muted small">
          {pre
            ? "They'll show as expected. When they type their name on the reception tablet, their details fill in for them."
            : "Use this when someone arrives and doesn't use the tablet. They're signed in from now."}
        </p>
        <form onSubmit={submit}>
          <section>
            <label className="field">Full name<input id="n-name" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
            <div className="two">
              <label className="field">Company<input id="n-company" value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })} /></label>
              <label className="field">Email<input id="n-email" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
            </div>
            <div className="two">
              <label className="field">Visiting
                <select id="n-host" value={f.hostId} onChange={(e) => setF({ ...f, hostId: e.target.value })}>
                  <option value="">Choose a person</option>
                  {hosts.filter((h) => h.active).map((h) => <option key={h.id} value={h.id}>{h.full_name}</option>)}
                </select>
              </label>
              <label className="field">Car registration<input id="n-car" value={f.car} onChange={(e) => setF({ ...f, car: e.target.value })} /></label>
            </div>
            {pre && <label className="field">Expected at<input id="n-when" type="datetime-local" required value={f.when} onChange={(e) => setF({ ...f, when: e.target.value })} /></label>}
            <label className="field">Notes<textarea id="n-notes" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></label>
            <div className="row">
              <button className="btn primary" disabled={busy}>{pre ? "Pre-register" : "Sign in now"}</button>
              {err && <span className="err">{err}</span>}
            </div>
          </section>
        </form>
      </aside>
    </>
  );
}
