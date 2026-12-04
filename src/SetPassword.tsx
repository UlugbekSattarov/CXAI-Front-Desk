import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "./lib/supabase";
import { useAuth } from "./lib/auth";

export default function SetPassword() {
  const { profile } = useAuth();
  const nav = useNavigate();
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (pw.length < 10) return setErr("Use at least 10 characters.");
    if (pw !== pw2) return setErr("The two passwords don't match.");
    const { error } = await supabase.auth.updateUser({ password: pw });
    if (error) return setErr(error.message);
    nav(profile?.role === "kiosk" ? "/reception" : "/visits", { replace: true });
  }

  return (
    <div className="center">
      <form className="card" onSubmit={submit}>
        <img src="/logo.png" alt="NCRi / CXAi" />
        <h2>Set your password</h2>
        <p className="muted small" style={{ margin: 0 }}>{profile?.email}</p>
        <label className="field">New password<input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></label>
        <label className="field">Type it again<input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></label>
        <button className="btn primary">Save password</button>
        {err && <p className="err">{err}</p>}
      </form>
    </div>
  );
}
