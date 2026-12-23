import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useAuth } from "../lib/auth";
import { supabase } from "../lib/supabase";
import { errorText } from "../lib/format";
import { PERMISSIONS, togglePermission } from "../lib/permissions";
import type { Profile, Role, UserGroup } from "../lib/types";

function useGroups() {
  const [groups, setGroups] = useState<UserGroup[]>([]);
  const load = useCallback(async () => {
    const { data } = await supabase.from("user_groups").select("*").order("created_at");
    setGroups((data as UserGroup[]) ?? []);
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  return { groups, reload: load };
}

/** The menu shows one list; behind it are the two fixed roles plus the groups. */
type Access = { role: Role; group_id: string | null };
const toAccess = (v: string): Access => (v === "admin" || v === "kiosk" ? { role: v, group_id: null } : { role: "reception", group_id: v });

function AccessSelect({ value, groups, disabled, onChange }: { value: string; groups: UserGroup[]; disabled?: boolean; onChange: (v: string) => void }) {
  return (
    <select aria-label="Group" required value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      <option value="admin">Administrator</option>
      {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
      <option value="kiosk">Reception tablet</option>
    </select>
  );
}

export function Users() {
  const { profile, sites, homeSite } = useAuth();
  const { groups } = useGroups();
  const standard = groups.find((g) => g.is_default)?.id ?? "";
  const [rows, setRows] = useState<Profile[]>([]);
  const [f, setF] = useState({ email: "", full_name: "", access: "", site_id: homeSite?.id ?? "" });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = () => supabase.from("profiles").select("*").order("created_at").then(({ data }) => setRows((data as Profile[]) ?? []));
  useEffect(() => {
    load();
  }, []);

  async function invite(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    const email = f.email.trim().toLowerCase();
    const access = toAccess(f.access || standard);
    const { data, error } = await supabase.functions.invoke("invite-user", {
      body: { email, full_name: f.full_name, role: access.role, redirect_to: `${location.origin}/set-password` },
    });
    if (error || data?.error) return setMsg({ ok: false, text: data?.error ?? errorText(error) });
    const { data: set, error: e2 } = await supabase.from("profiles").update({ ...access, site_id: f.site_id || null }).eq("email", email).select("id");
    if (e2 || !set?.length) setMsg({ ok: false, text: `Invite sent to ${email}, but the group and site weren't saved. Set them in the list below.` });
    else setMsg({ ok: true, text: `Invite sent to ${email}. They'll get an email to set their password.` });
    setF({ ...f, email: "", full_name: "" });
    load();
  }
  async function update(p: Profile, patch: Partial<Profile>) {
    const { error } = await supabase.from("profiles").update(patch).eq("id", p.id);
    setMsg(error ? { ok: false, text: errorText(error) } : { ok: true, text: "Saved." });
    load();
  }
  const siteOptions = sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>);

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <p className="muted" style={{ margin: 0 }}>
        Administrators can change everything at every site. A reception tablet can only run the sign-in screen for its site. Everyone else gets what their group allows.
      </p>
      <form className="panel row" onSubmit={invite}>
        <input type="email" required placeholder="Email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        <input placeholder="Name" value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} />
        <AccessSelect value={f.access || standard} groups={groups} onChange={(access) => setF({ ...f, access })} />
        <select aria-label="Site" value={f.site_id} onChange={(e) => setF({ ...f, site_id: e.target.value })}>{siteOptions}</select>
        <button className="btn primary">Send invite</button>
      </form>
      {msg && <p className={msg.ok ? "ok" : "err"} style={{ margin: 0 }}>{msg.text}</p>}
      <div className="table-wrap">
        <table>
          <thead><tr><th>Name</th><th>Email</th><th>Group</th><th>Site</th><th>Status</th></tr></thead>
          <tbody>
            {rows.map((p) => {
              const me = p.id === profile?.id;
              return (
                <tr key={p.id}>
                  <td>{p.full_name || "No name"}{me && <span className="tag">you</span>}</td>
                  <td>{p.email}</td>
                  <td><AccessSelect value={p.role === "reception" ? (p.group_id ?? standard) : p.role} groups={groups} disabled={me} onChange={(v) => update(p, toAccess(v))} /></td>
                  <td><select aria-label="Site" value={p.site_id ?? ""} onChange={(e) => update(p, { site_id: e.target.value })}>{!p.site_id && <option value="">Not set</option>}{siteOptions}</select></td>
                  <td>
                    <label className="check">
                      <input type="checkbox" checked={p.active} disabled={me} onChange={(e) => update(p, { active: e.target.checked })} />
                      {p.active ? "Active" : "Blocked"}
                    </label>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const blank = { id: "", name: "", description: "", permissions: ["visits.view"], all_sites: false, is_default: false } as UserGroup;

export function Groups() {
  const { groups, reload } = useGroups();
  const [edit, setEdit] = useState<UserGroup | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    const { id, name, description, permissions, all_sites } = edit!;
    const row = { name: name.trim(), description: description.trim(), permissions, all_sites };
    const { error } = await (id ? supabase.from("user_groups").update(row).eq("id", id) : supabase.from("user_groups").insert(row));
    if (error) return setMsg({ ok: false, text: error.code === "23505" ? "There's already a group with that name." : errorText(error) });
    setMsg({ ok: true, text: `Saved "${row.name}".` });
    setEdit(null);
    reload();
  }
  async function remove(g: UserGroup) {
    const { error } = await supabase.from("user_groups").delete().eq("id", g.id);
    if (error) return setMsg({ ok: false, text: error.code === "23503" ? "People are still in this group. Move them to another group first." : errorText(error) });
    setMsg({ ok: true, text: `Deleted "${g.name}".` });
    setEdit(null);
    reload();
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <p className="muted" style={{ margin: 0 }}>A group decides what its members can do. Put people in a group under Users.</p>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Group</th><th>Can</th><th>Sites</th><th /></tr></thead>
          <tbody>
            {groups.map((g) => (
              <tr key={g.id}>
                <td><strong>{g.name}</strong>{g.is_default && <span className="tag">default</span>}<div className="muted small">{g.description}</div></td>
                <td className="small">{PERMISSIONS.filter(([k]) => g.permissions.includes(k)).map(([, l]) => l).join(", ") || "Nothing yet"}</td>
                <td>{g.all_sites ? "All sites" : "Own site"}</td>
                <td><button className="btn sm" onClick={() => { setEdit(g); setMsg(null); }}>Edit</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row">
        {!edit && <button className="btn primary" onClick={() => { setEdit(blank); setMsg(null); }}>Create a group</button>}
        {msg && <span className={msg.ok ? "ok" : "err"}>{msg.text}</span>}
      </div>
      {edit && (
        <form className="panel" style={{ display: "grid", gap: 12, maxWidth: 640 }} onSubmit={save}>
          <h2>{edit.id ? `Edit ${edit.name}` : "Create a group"}</h2>
          <div className="two">
            <label className="field">Group name<input required value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></label>
            <label className="field">Description<input value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></label>
          </div>
          {PERMISSIONS.map(([key, label, hint]) => (
            <label key={key} className="check">
              <input type="checkbox" checked={edit.permissions.includes(key)} onChange={(e) => setEdit({ ...edit, permissions: togglePermission(edit.permissions, key, e.target.checked) })} />
              <span>{label} <span className="muted small">{hint}</span></span>
            </label>
          ))}
          <label className="check" style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}>
            <input type="checkbox" checked={edit.all_sites} onChange={(e) => setEdit({ ...edit, all_sites: e.target.checked })} />Works at all sites, not just their own
          </label>
          <div className="row">
            <button className="btn dark">Save group</button>
            <button type="button" className="btn" onClick={() => setEdit(null)}>Cancel</button>
            <span className="grow" />
            {edit.id && !edit.is_default && <button type="button" className="btn danger" onClick={() => remove(edit)}>Delete group</button>}
          </div>
        </form>
      )}
    </div>
  );
}
