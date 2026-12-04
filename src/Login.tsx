import { useState, type FormEvent } from "react";
import { supabase } from "./lib/supabase";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"login" | "reset">("login");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    if (mode === "login") {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) setMsg({ ok: false, text: "That email and password don't match. Try again or reset your password." });
    } else {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${location.origin}/set-password`,
      });
      setMsg(error ? { ok: false, text: error.message } : { ok: true, text: "Check your email for a reset link." });
    }
    setBusy(false);
  }

  return (
    <div className="center">
      <form className="card" onSubmit={submit}>
        <img src="/logo.png" alt="NCRi / CXAi" />
        <div>
          <h2>CXAI Front Desk</h2>
          <p className="muted small" style={{ margin: "4px 0 0" }}>
            {mode === "login" ? "Sign in to the dashboard or set up a reception tablet." : "We'll email you a link to set a new password."}
          </p>
        </div>
        <label className="field">
          Email
          <input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        {mode === "login" && (
          <label className="field">
            Password
            <input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
        )}
        <button className="btn primary" disabled={busy}>{mode === "login" ? "Sign in" : "Send reset link"}</button>
        {msg && <p className={msg.ok ? "ok" : "err"}>{msg.text}</p>}
        <button type="button" className="btn sm" style={{ justifySelf: "start" }} onClick={() => { setMode(mode === "login" ? "reset" : "login"); setMsg(null); }}>
          {mode === "login" ? "Forgot password?" : "Back to sign in"}
        </button>
      </form>
    </div>
  );
}
