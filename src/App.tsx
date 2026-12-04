import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./lib/auth";
import { configured } from "./lib/supabase";
import Login from "./Login";
import SetPassword from "./SetPassword";
import Kiosk from "./kiosk/Kiosk";
import Layout from "./dashboard/Layout";
import Timeline from "./dashboard/Timeline";
import PreRegistrations from "./dashboard/PreRegistrations";
import Evacuation from "./dashboard/Evacuation";
import Settings from "./dashboard/Settings";
import AuditLog from "./dashboard/AuditLog";

export default function App() {
  const { loading, session, profile } = useAuth();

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

  const home = profile.role === "kiosk" ? "/reception" : "/visits";
  return (
    <Routes>
      <Route path="/reception" element={<Kiosk />} />
      <Route path="/set-password" element={<SetPassword />} />
      {profile.role !== "kiosk" && (
        <Route element={<Layout />}>
          <Route path="/visits" element={<Timeline />} />
          <Route path="/pre-registrations" element={<PreRegistrations />} />
          <Route path="/evacuation" element={<Evacuation />} />
          {profile.role === "admin" && <Route path="/settings" element={<Settings />} />}
          {profile.role === "admin" && <Route path="/audit-log" element={<AuditLog />} />}
        </Route>
      )}
      <Route path="*" element={<Navigate to={home} replace />} />
    </Routes>
  );
}
