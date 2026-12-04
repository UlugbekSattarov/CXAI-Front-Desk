import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "../lib/auth";
import { supabase } from "../lib/supabase";
import type { Host, Notice, Profile, Role } from "../lib/types";
import { errorText } from "../lib/format";
import { useHosts } from "./useVisits";

type Tab = "people" | "notices" | "site" | "users";

export default function Settings() {
  const [tab, setTab] = useState<Tab>("people");
  return (
    <>
      <div className="page-title">
        <div>
          <h1>Settings</h1>
          <p className="muted" style={{ margin: "4px 0 0" }}>Changes reach the reception tablet within a few minutes, or straight away after it's reloaded.</p>
        </div>
      </div>
      <div className="chips" style={{ marginBottom: 16 }}>
        {([["people", "People visitors can see"], ["notices", "Notices"], ["site", "Site"], ["users", "Dashboard users"]] as [Tab, string][]).map(([t, l]) => (
          <button key={t} className={`chip ${tab === t ? "on" : ""}`} onClick={() => setTab(t)}>{l}</button>
        ))}
      </div>
      {tab === "people" && <People />}
      {tab === "notices" && <Notices />}
      {tab === "site" && <SiteForm />}
      {tab === "users" && <Users />}
    </>
  );
}

function People() {
  const { site } = useAuth();
  const { hosts, reload } = useHosts(site?.id);
  const [f, setF] = useState({ full_name: "", email: "", job_title: "" });
  const [edit, setEdit] = useState<Host | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function add(e: FormEvent) {
    e.preventDefault();
    const { error } = await supabase.from("hosts").insert({ ...f, site_id: site!.id });
    if (error) return setErr(errorText(error));
    setF({ full_name: "", email: "", job_title: "" });
    setErr(null);
    reload();
  }
  async function save(h: Host) {
    const { error } = await supabase.from("hosts").update({ full_name: h.full_name, email: h.email, job_title: h.job_title, active: h.active }).eq("id", h.id);
    setErr(error ? errorText(error) : null);
    if (!error) setEdit(null);
    reload();
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <p className="muted" style={{ margin: 0 }}>Visitors pick one of these people when they sign in, and that person gets the arrival email.</p>
      <form className="panel row" onSubmit={add}>
        <input id="h-name" required placeholder="Full name" value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} />
        <input id="h-email" type="email" required placeholder="Work email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        <input id="h-title" placeholder="Job title (optional)" value={f.job_title} onChange={(e) => setF({ ...f, job_title: e.target.value })} />
        <button className="btn primary">Add person</button>
        {err && <span className="err">{err}</span>}
      </form>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Name</th><th>Email</th><th>Job title</th><th>Shown on tablet</th><th /></tr></thead>
          <tbody>
            {hosts.map((h) =>
              edit?.id === h.id ? (
                <tr key={h.id}>
                  <td><input value={edit.full_name} onChange={(e) => setEdit({ ...edit, full_name: e.target.value })} /></td>
                  <td><input type="email" value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></td>
                  <td><input value={edit.job_title} onChange={(e) => setEdit({ ...edit, job_title: e.target.value })} /></td>
                  <td><input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /></td>
                  <td className="row"><button className="btn sm dark" onClick={() => save(edit)}>Save</button><button className="btn sm" onClick={() => setEdit(null)}>Cancel</button></td>
                </tr>
              ) : (
                <tr key={h.id}>
                  <td><strong>{h.full_name}</strong></td>
                  <td>{h.email}</td>
                  <td>{h.job_title}</td>
                  <td>{h.active ? "Yes" : <span className="muted">Hidden</span>}</td>
                  <td><button className="btn sm" onClick={() => setEdit(h)}>Edit</button></td>
                </tr>
              ),
            )}
          </tbody>
        </table>
        {!hosts.length && <div className="empty">Add the people visitors come to see, starting with reception.</div>}
      </div>
    </div>
  );
}

function Notices() {
  const { site } = useAuth();
  const [rows, setRows] = useState<Notice[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const load = () => supabase.from("notices").select("*").order("sort_order").then(({ data }) => setRows((data as Notice[]) ?? []));
  useEffect(() => {
    load();
  }, []);

  async function save(n: Notice) {
    const { error } = await supabase.from("notices").update({ title: n.title, body: n.body, requires_signature: n.requires_signature, active: n.active, sort_order: n.sort_order, updated_at: new Date().toISOString() }).eq("id", n.id);
    setMsg(error ? errorText(error) : `Saved "${n.title}".`);
  }
  async function add() {
    await supabase.from("notices").insert({ site_id: site!.id, title: "New notice", body: "", sort_order: rows.length + 1, active: false });
    load();
  }
  const upd = (i: number, patch: Partial<Notice>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <p className="muted" style={{ margin: 0 }}>Visitors read these in order when they sign in. A notice that needs a signature gets a signature box, and the visitor is emailed a signed copy.</p>
      {rows.map((n, i) => (
        <div key={n.id} className="panel" style={{ display: "grid", gap: 10 }}>
          <div className="two">
            <label className="field">Title<input value={n.title} onChange={(e) => upd(i, { title: e.target.value })} /></label>
            <label className="field">Order<input type="number" value={n.sort_order} onChange={(e) => upd(i, { sort_order: Number(e.target.value) })} /></label>
          </div>
          <label className="field">Text<textarea style={{ minHeight: 160 }} value={n.body} onChange={(e) => upd(i, { body: e.target.value })} /></label>
          <div className="row">
            <label className="check"><input type="checkbox" checked={n.requires_signature} onChange={(e) => upd(i, { requires_signature: e.target.checked })} />Needs a signature</label>
            <label className="check"><input type="checkbox" checked={n.active} onChange={(e) => upd(i, { active: e.target.checked })} />Shown to visitors</label>
            <span className="grow" />
            <button className="btn dark" onClick={() => save(n)}>Save</button>
          </div>
        </div>
      ))}
      <div className="row"><button className="btn" onClick={add}>Add a notice</button>{msg && <span className="ok">{msg}</span>}</div>
    </div>
  );
}

function SiteForm() {
  const { site, refresh } = useAuth();
  const [f, setF] = useState({ name: site?.name ?? "", address: site?.address ?? "" });
  const [msg, setMsg] = useState<string | null>(null);
  async function save(e: FormEvent) {
    e.preventDefault();
    const { error } = await supabase.from("sites").update(f).eq("id", site!.id);
    setMsg(error ? errorText(error) : "Saved.");
    refresh();
  }
  return (
    <form className="panel" style={{ display: "grid", gap: 12, maxWidth: 560 }} onSubmit={save}>
      <label className="field">Site name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
      <label className="field">Address<input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></label>
      <div className="row"><button className="btn dark">Save</button>{msg && <span className="ok">{msg}</span>}</div>
    </form>
  );
}

function Users() {
  const { profile } = useAuth();
  const [rows, setRows] = useState<Profile[]>([]);
  const [f, setF] = useState({ email: "", full_name: "", role: "reception" as Role });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = () => supabase.from("profiles").select("*").order("created_at").then(({ data }) => setRows((data as Profile[]) ?? []));
  useEffect(() => {
    load();
  }, []);

  async function invite(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    const { data, error } = await supabase.functions.invoke("invite-user", { body: { ...f, redirect_to: `${location.origin}/set-password` } });
    if (error || data?.error) return setMsg({ ok: false, text: data?.error ?? errorText(error) });
    setMsg({ ok: true, text: `Invite sent to ${f.email}. They'll get an email to set their password.` });
    setF({ email: "", full_name: "", role: "reception" });
    load();
  }
  async function update(p: Profile, patch: Partial<Profile>) {
    const { error } = await supabase.from("profiles").update(patch).eq("id", p.id);
    setMsg(error ? { ok: false, text: errorText(error) } : { ok: true, text: "Saved." });
    load();
  }

  const ROLE: Record<Role, string> = { admin: "Administrator", reception: "Reception", kiosk: "Reception tablet" };
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <p className="muted" style={{ margin: 0 }}>
        Administrators can change everything. Reception can see visits, sign people in and out, pre-register and export. A reception tablet account can only run the sign-in screen.
      </p>
      <form className="panel row" onSubmit={invite}>
        <input type="email" required placeholder="Email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        <input placeholder="Name" value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} />
        <select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })}>
          {(Object.keys(ROLE) as Role[]).map((r) => <option key={r} value={r}>{ROLE[r]}</option>)}
        </select>
        <button className="btn primary">Send invite</button>
      </form>
      {msg && <p className={msg.ok ? "ok" : "err"} style={{ margin: 0 }}>{msg.text}</p>}
      <div className="table-wrap">
        <table>
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th></tr></thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id}>
                <td>{p.full_name || "—"}{p.id === profile?.id && <span className="tag">you</span>}</td>
                <td>{p.email}</td>
                <td>
                  <select value={p.role} disabled={p.id === profile?.id} onChange={(e) => update(p, { role: e.target.value as Role })}>
                    {(Object.keys(ROLE) as Role[]).map((r) => <option key={r} value={r}>{ROLE[r]}</option>)}
                  </select>
                </td>
                <td>
                  <label className="check">
                    <input type="checkbox" checked={p.active} disabled={p.id === profile?.id} onChange={(e) => update(p, { active: e.target.checked })} />
                    {p.active ? "Active" : "Blocked"}
                  </label>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
