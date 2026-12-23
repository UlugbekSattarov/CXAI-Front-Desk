import { useEffect, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { supabase } from "../lib/supabase";
import type { Permission } from "../lib/permissions";
import type { Host, Notice } from "../lib/types";
import { errorText } from "../lib/format";
import { useHosts } from "./useVisits";
import Sites from "./Sites";
import { Groups, Users } from "./Users";

type Tab = "people" | "notices" | "sites" | "users" | "groups";
const TABS: [Tab, string, Permission | "admin"][] = [
  ["people", "People visitors can see", "people.manage"],
  ["notices", "Notices", "notices.manage"],
  ["sites", "Sites and welcome screens", "sites.manage"],
  ["users", "Users", "admin"],
  ["groups", "User groups", "admin"],
];
const tabsFor = (can: (p: Permission) => boolean, admin: boolean) => TABS.filter(([, , need]) => (need === "admin" ? admin : can(need)));
export const canOpenSettings = (can: (p: Permission) => boolean, admin: boolean) => tabsFor(can, admin).length > 0;

export default function Settings() {
  const { can, profile, site, sites } = useAuth();
  const tabs = tabsFor(can, profile?.role === "admin");
  const [params, setParams] = useSearchParams();
  const tab = tabs.find(([t]) => t === params.get("tab"))?.[0] ?? tabs[0]?.[0];
  return (
    <>
      <div className="page-title">
        <div>
          <h1>Settings</h1>
          <p className="muted" style={{ margin: "4px 0 0" }}>
            {sites.length > 1 && (tab === "people" || tab === "notices") && <>For <strong>{site?.name}</strong>. </>}
            Changes reach the reception tablet within a few minutes, or straight away after it's reloaded.
          </p>
        </div>
      </div>
      <div className="chips" style={{ marginBottom: 16 }}>
        {tabs.map(([t, l]) => (
          <button key={t} className={`chip ${tab === t ? "on" : ""}`} onClick={() => setParams({ tab: t }, { replace: true })}>{l}</button>
        ))}
      </div>
      {tab === "people" && <People />}
      {tab === "notices" && <Notices />}
      {tab === "sites" && <Sites />}
      {tab === "users" && <Users />}
      {tab === "groups" && <Groups />}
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
  const load = () => supabase.from("notices").select("*").eq("site_id", site!.id).order("sort_order").then(({ data }) => setRows((data as Notice[]) ?? []));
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
