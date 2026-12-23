import { useEffect } from "react";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "./lib/auth";
import { configured, supabase } from "./lib/supabase";
import Login from "./Login";
import SetPassword from "./SetPassword";
import Kiosk from "./kiosk/Kiosk";
import Layout from "./dashboard/Layout";
import Timeline from "./dashboard/Timeline";
import PreRegistrations from "./dashboard/PreRegistrations";
import Evacuation from "./dashboard/Evacuation";
import Settings, { canOpenSettings } from "./dashboard/Settings";
import AuditLog from "./dashboard/AuditLog";

export default function App() {
  const { loading, session, profile, can, allSites } = useAuth();
  const { pathname } = useLocation();

  if (!configured) {
    return (
      <div className="center">
        <div className="card">
          <img src="/logo.png" alt="NCRi / CXAi" />
          <h2>Almost there</h2>
          <p className="muted">
            This copy of CXAI Front Desk isn't connected to a database yet. Add VITE_SUPABASE_URL and
            VITE_SUPABASE_ANON_KEY to the hosting settings, then deploy again. The README has the steps.
          </p>
        </div>
      </div>
    );
  }
  if (loading) return <div className="center muted">Loading…</div>;
  if (pathname === "/sign-out") return <SignOut />;
  if (!session) return <Login />;
  if (!profile || !profile.active) {
    return (
      <div className="center">
        <div className="card">
          <h2>No access yet</h2>
          <p className="muted">Your account exists but hasn't been given access. Ask a CXAI administrator.</p>
        </div>
      </div>
    );
  }

  const kiosk = profile.role === "kiosk";
  const visits = can("visits.view");
  const settings = canOpenSettings(can, profile.role === "admin");
  const audit = can("audit.view") && allSites;
  const home = kiosk ? "/reception" : visits ? "/visits" : settings ? "/settings" : audit ? "/audit-log" : null;
  if (!home) {
    return (
      <div className="center">
        <div className="card">
          <h2>Nothing to show yet</h2>
          <p className="muted">Your group doesn't have any permissions. Ask a CXAI administrator.</p>
        </div>
      </div>
    );
  }
  return (
    <Routes>
      {(kiosk || can("visits.manage")) && <Route path="/reception" element={<Kiosk />} />}
      <Route path="/set-password" element={<SetPassword />} />
      {!kiosk && (
        <Route element={<Layout />}>
          {visits && <Route path="/visits" element={<Timeline />} />}
          {visits && <Route path="/pre-registrations" element={<PreRegistrations />} />}
          {visits && <Route path="/evacuation" element={<Evacuation />} />}
          {settings && <Route path="/settings" element={<Settings />} />}
          {audit && <Route path="/audit-log" element={<AuditLog />} />}
        </Route>
      )}
      <Route path="*" element={<Navigate to={home} replace />} />
    </Routes>
  );
}

/** Opening /sign-out always works, whichever account this browser is signed in with. */
function SignOut() {
  const nav = useNavigate();
  useEffect(() => {
    // Only this browser: a tablet using the same account stays signed in.
    supabase.auth.signOut({ scope: "local" }).finally(() => nav("/", { replace: true }));
  }, [nav]);
  return <div className="center muted">Signing out…</div>;
}
