import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { supabase } from "../lib/supabase";

export default function Layout() {
  const { profile, site } = useAuth();
  const admin = profile?.role === "admin";
  return (
    <>
      <header className="app-head">
        <div className="inner">
          <img src="/logo.png" alt="NCRi / CXAi" />
          <nav>
            <NavLink to="/visits">Visits</NavLink>
            <NavLink to="/pre-registrations">Pre-registrations</NavLink>
            <NavLink to="/evacuation">Evacuation</NavLink>
            {admin && <NavLink to="/settings">Settings</NavLink>}
            {admin && <NavLink to="/audit-log">Audit log</NavLink>}
          </nav>
          <div className="me">
            <span className="hide-sm">
              {profile?.full_name || profile?.email} · {admin ? "Administrator" : "Reception"} · {site?.name}
            </span>
            <a href="/reception" className="btn sm">Reception screen</a>
            <button className="btn sm" onClick={() => supabase.auth.signOut()}>Sign out</button>
          </div>
        </div>
      </header>
      <main className="page">
        <Outlet />
      </main>
    </>
  );
}
