import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { supabase } from "../lib/supabase";
import { canOpenSettings } from "./Settings";

export default function Layout() {
  const { profile, group, site, sites, allSites, can, chooseSite } = useAuth();
  const admin = profile?.role === "admin";
  return (
    <>
      <header className="app-head">
        <div className="inner">
          <img src="/logo.png" alt="NCRi / CXAi" />
          <nav>
            {can("visits.view") && <NavLink to="/visits">Visits</NavLink>}
            {can("visits.view") && <NavLink to="/pre-registrations">Pre-registrations</NavLink>}
            {can("visits.view") && <NavLink to="/evacuation">Evacuation</NavLink>}
            {canOpenSettings(can, admin) && <NavLink to="/settings">Settings</NavLink>}
            {can("audit.view") && allSites && <NavLink to="/audit-log">Audit log</NavLink>}
          </nav>
          <div className="me">
            {sites.length > 1 ? (
              <select aria-label="Site" value={site?.id} onChange={(e) => chooseSite(e.target.value)}>
                {sites.filter((s) => s.active || s.id === site?.id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            ) : (
              <span className="hide-sm">{site?.name}</span>
            )}
            <span className="hide-sm">
              {profile?.full_name || profile?.email} · {admin ? "Administrator" : group?.name}
            </span>
            {can("visits.manage") && <a href="/reception" className="btn sm">Reception screen</a>}
            <button className="btn sm" onClick={() => supabase.auth.signOut()}>Sign out</button>
          </div>
        </div>
      </header>
      <main className="page">
        {/* A new site starts every page afresh, so nothing from the last one lingers. */}
        <Outlet key={site?.id} />
      </main>
    </>
  );
}
