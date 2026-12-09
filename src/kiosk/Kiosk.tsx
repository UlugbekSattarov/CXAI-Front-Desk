import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { supabase, BUCKET } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { errorText, time } from "../lib/format";
import SignaturePad from "../components/SignaturePad";
import Camera from "../components/Camera";
import { badgePng, isNativeApp, printBadge, printBadgeInBrowser, type BadgeInfo } from "../lib/badge";
import PrinterSettings from "./PrinterSettings";
import "./kiosk.css";

interface KHost { id: string; full_name: string; job_title: string }
interface KNotice { id: string; title: string; body: string; requires_signature: boolean }
interface Expected { id: string; full_name: string; company: string; host_id: string | null }
interface SignedIn { id: string; full_name: string; signed_in_at: string }

type Step =
  | { k: "welcome" }
  | { k: "name" }
  | { k: "expected"; matches: Expected[] }
  | { k: "details" }
  | { k: "hosts" }
  | { k: "idphoto" }
  | { k: "notice"; i: number }
  | { k: "photo" }
  | { k: "saving" }
  | { k: "done-in"; badge: string | null; printed: boolean; printFailed: boolean }
  | { k: "signout" }
  | { k: "done-out"; at: string };

interface Draft {
  id: string;
  expectedId: string | null;
  fullName: string;
  company: string;
  email: string;
  hostId: string | null;
  car: string;
  idPhoto: Blob | null;
  idPreview: string | null;
  photo: Blob | null;
  photoPreview: string | null;
  signature: Blob | null;
  accepted: { id: string; title: string; at: string }[];
}

const IDLE_MS = 90_000;
const newDraft = (): Draft => ({
  id: crypto.randomUUID(),
  expectedId: null,
  fullName: "",
  company: "",
  email: "",
  hostId: null,
  car: "",
  idPhoto: null,
  idPreview: null,
  photo: null,
  photoPreview: null,
  signature: null,
  accepted: [],
});

export default function Kiosk() {
  const { site, profile } = useAuth();
  const [step, setStep] = useState<Step>({ k: "welcome" });
  const [draft, setDraft] = useState<Draft>(newDraft);
  const [hosts, setHosts] = useState<KHost[]>([]);
  const [notices, setNotices] = useState<KNotice[]>([]);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(new Date());
  const idle = useRef<number>(0);
  const clockTaps = useRef<number[]>([]);
  const [printerOpen, setPrinterOpen] = useState(false);
  // Five quick taps on the clock open the badge printer settings.
  const tapClock = () => {
    const t = Date.now();
    clockTaps.current = [...clockTaps.current.filter((x) => t - x < 3000), t];
    if (clockTaps.current.length >= 5) {
      clockTaps.current = [];
      setPrinterOpen(true);
    }
  };

  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  const loadLists = useCallback(async () => {
    const [h, n] = await Promise.all([supabase.rpc("kiosk_hosts"), supabase.rpc("kiosk_notices")]);
    if (h.error || n.error) setError(errorText(h.error || n.error));
    else setError(null);
    setHosts((h.data as KHost[]) ?? []);
    setNotices((n.data as KNotice[]) ?? []);
  }, []);

  const reset = useCallback(() => {
    setDraft((d) => {
      if (d.photoPreview) URL.revokeObjectURL(d.photoPreview);
      if (d.idPreview) URL.revokeObjectURL(d.idPreview);
      return newDraft();
    });
    setConfirmCancel(false);
    setError(null);
    setStep({ k: "welcome" });
    loadLists(); // pick up staff or notice changes made on the dashboard
  }, [loadLists]);

  useEffect(() => {
    loadLists();
    const t = window.setInterval(() => setNow(new Date()), 15_000);
    const refresh = window.setInterval(loadLists, 10 * 60_000);
    return () => {
      clearInterval(t);
      clearInterval(refresh);
    };
  }, [loadLists]);

  // Go back to the welcome screen when nobody touches the tablet for a while.
  useEffect(() => {
    const bump = () => {
      clearTimeout(idle.current);
      idle.current = window.setTimeout(reset, IDLE_MS);
    };
    bump();
    window.addEventListener("pointerdown", bump);
    window.addEventListener("keydown", bump);
    return () => {
      clearTimeout(idle.current);
      window.removeEventListener("pointerdown", bump);
      window.removeEventListener("keydown", bump);
    };
  }, [reset]);

  useEffect(() => {
    if (step.k === "done-in" || step.k === "done-out") {
      const t = window.setTimeout(reset, step.k === "done-in" && step.badge ? 15000 : 6000);
      return () => clearTimeout(t);
    }
  }, [step, reset]);

  const hostName = hosts.find((h) => h.id === draft.hostId)?.full_name;

  async function afterName(e: FormEvent) {
    e.preventDefault();
    if (!draft.fullName.trim()) return;
    const { data } = await supabase.rpc("kiosk_find_expected", { q: draft.fullName });
    const matches = (data as Expected[]) ?? [];
    setStep(matches.length ? { k: "expected", matches } : { k: "details" });
  }

  function nextAfterDetails() {
    setStep(notices.length ? { k: "notice", i: 0 } : { k: "photo" });
  }

  function acceptNotice(i: number) {
    const n = notices[i]!;
    setDraft((d) => ({
      ...d,
      accepted: [...d.accepted.filter((a) => a.id !== n.id), { id: n.id, title: n.title, at: new Date().toISOString() }],
    }));
    setStep(i + 1 < notices.length ? { k: "notice", i: i + 1 } : { k: "photo" });
  }

  async function save(photo: Blob | null) {
    setStep({ k: "saving" });
    setError(null);
    try {
      const up = async (name: string, blob: Blob | null, type: string) => {
        if (!blob) return null;
        const path = `${draft.id}/${name}`;
        const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: type, upsert: true });
        if (error) throw error;
        return path;
      };
      const [photoPath, idPath, sigPath] = await Promise.all([
        up("photo.jpg", photo, "image/jpeg"),
        up("id.jpg", draft.idPhoto, "image/jpeg"),
        up("signature.png", draft.signature, "image/png"),
      ]);
      const { data, error } = await supabase.rpc("kiosk_sign_in", {
        p_id: draft.id,
        p_expected_id: draft.expectedId,
        p_full_name: draft.fullName,
        p_company: draft.company,
        p_email: draft.email,
        p_host_id: draft.hostId,
        p_car_registration: draft.car,
        p_photo_path: photoPath,
        p_id_photo_path: idPath,
        p_signature_path: sigPath,
        p_notices: draft.accepted,
      });
      if (error) throw error;
      // Emails go out in the background; a failure here never blocks the visitor.
      supabase.functions.invoke("visit-notify", { body: { visit_id: data } }).catch(() => {});
      // The badge is drawn here; the Android app prints it if a printer is connected.
      let badge: string | null = null;
      let printed = false;
      let printFailed = false;
      const info: BadgeInfo = {
        visitId: String(data),
        fullName: draft.fullName,
        company: draft.company,
        hostName,
        siteName: site?.name,
        signedInAt: new Date(),
        photoUrl: photo ? URL.createObjectURL(photo) : draft.photoPreview,
      };
      try {
        badge = await badgePng(info);
      } catch {
        /* a badge problem never blocks the sign-in */
      }
      try {
        printed = await printBadge(info);
      } catch {
        printFailed = true;
      }
      setStep({ k: "done-in", badge, printed, printFailed });
    } catch (e) {
      setError(`Sorry, that didn't save: ${errorText(e)}. Please try again or ask reception.`);
      setStep({ k: "photo" });
    }
  }

  const cancellable = !["welcome", "saving", "done-in", "done-out"].includes(step.k);

  return (
    <div className="kiosk">
      {cancellable && (
        <div className="k-top">
          <button className="k-icon" aria-label="Back" onClick={() => back(step, notices.length, setStep)}>
            ←
          </button>
          <button className="k-icon" aria-label="Cancel" onClick={() => setConfirmCancel(true)}>
            ✕
          </button>
        </div>
      )}

      {step.k === "welcome" && (
        <div className="k-welcome">
          <header>
            <img src="/logo.png" alt="NCRi / CXAi" />
            <span className="k-clock" onClick={tapClock}>{now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>
          </header>
          <div className="k-hello">
            <h1>
              <span>Welcome to CXAI.</span>
              Please sign in here.
            </h1>
            <p>{site?.name}</p>
          </div>
          <div className="k-choices">
            <button className="k-big in" onClick={() => setStep({ k: "name" })}>
              Sign in <small>I've just arrived</small>
            </button>
            <button className="k-big out" onClick={() => setStep({ k: "signout" })}>
              Sign out <small>I'm leaving</small>
            </button>
          </div>
          {error && <p className="k-err">{error}</p>}
          {profile?.role !== "kiosk" && (
            <p className="k-note">You're signed in as {profile?.email}. For a reception tablet, sign in with the kiosk account.</p>
          )}
        </div>
      )}

      {step.k === "name" && (
        <Screen>
          <form onSubmit={afterName} className="k-form">
            <label className="k-label" htmlFor="k-name">Your full name</label>
            <input id="k-name" className="k-input big" autoFocus autoComplete="off" value={draft.fullName} onChange={(e) => set({ fullName: e.target.value })} />
            <div className="k-actions">
              <button className="k-btn primary" disabled={!draft.fullName.trim()}>Continue</button>
            </div>
          </form>
        </Screen>
      )}

      {step.k === "expected" && (
        <Screen title="Are you expected today?">
          <div className="k-list">
            {step.matches.map((m) => (
              <button
                key={m.id}
                className="k-item"
                onClick={() => {
                  set({ expectedId: m.id, fullName: m.full_name, company: m.company || draft.company, hostId: m.host_id ?? draft.hostId });
                  setStep({ k: "details" });
                }}
              >
                {m.full_name}
                <small>{[m.company, hosts.find((h) => h.id === m.host_id)?.full_name && `visiting ${hosts.find((h) => h.id === m.host_id)?.full_name}`].filter(Boolean).join(" · ")}</small>
              </button>
            ))}
            <button className="k-item ghost" onClick={() => setStep({ k: "details" })}>
              No, that's not me
            </button>
          </div>
        </Screen>
      )}

      {step.k === "details" && (
        <Screen>
          <form
            className="k-form"
            onSubmit={(e) => {
              e.preventDefault();
              nextAfterDetails();
            }}
          >
            <Field label="Company" required>
              <input className="k-input" required value={draft.company} onChange={(e) => set({ company: e.target.value })} autoComplete="organization" />
            </Field>
            <Field label="Your email address" required>
              <input className="k-input" type="email" required value={draft.email} onChange={(e) => set({ email: e.target.value })} autoComplete="email" inputMode="email" />
            </Field>
            <Field label="Who are you visiting?" required>
              <button type="button" className="k-picker" onClick={() => setStep({ k: "hosts" })}>
                {hostName ?? <span className="k-mute">Choose a person</span>} <span>›</span>
              </button>
            </Field>
            <Field label="Car registration">
              <input className="k-input" value={draft.car} onChange={(e) => set({ car: e.target.value.toUpperCase() })} autoComplete="off" />
            </Field>
            <Field label="Photo ID">
              <button type="button" className="k-picker" onClick={() => setStep({ k: "idphoto" })}>
                {draft.idPreview ? <img src={draft.idPreview} alt="Photo ID" className="k-thumb" /> : <span className="k-mute">Take a photo of your ID</span>} <span>›</span>
              </button>
            </Field>
            <div className="k-actions">
              <button className="k-btn primary" disabled={!draft.hostId}>Continue</button>
            </div>
          </form>
        </Screen>
      )}

      {step.k === "hosts" && <HostPicker hosts={hosts} onPick={(id) => { set({ hostId: id }); setStep({ k: "details" }); }} />}

      {step.k === "idphoto" && (
        <Screen title="Show your photo ID to the camera">
          <Camera
            facing="environment"
            captureLabel="Take photo of ID"
            onCapture={(blob, url) => {
              if (draft.idPreview) URL.revokeObjectURL(draft.idPreview);
              set({ idPhoto: blob, idPreview: url });
              setStep({ k: "details" });
            }}
          />
        </Screen>
      )}

      {step.k === "notice" && (
        <NoticeStep
          key={notices[step.i]!.id}
          notice={notices[step.i]!}
          onSigned={(b) => set({ signature: b })}
          signed={!!draft.signature}
          onAccept={() => acceptNotice(step.i)}
        />
      )}

      {step.k === "photo" && (
        <Screen title="Smile! We'll take a quick photo for your visit">
          {draft.photoPreview ? (
            <div className="cam">
              <img src={draft.photoPreview} alt="Your photo" className="round" />
              <div className="k-actions split">
                <button className="k-btn" onClick={() => { URL.revokeObjectURL(draft.photoPreview!); set({ photo: null, photoPreview: null }); }}>
                  Retake
                </button>
                <button className="k-btn primary" onClick={() => save(draft.photo)}>
                  Finish signing in
                </button>
              </div>
            </div>
          ) : (
            <Camera facing="user" round onCapture={(blob, url) => set({ photo: blob, photoPreview: url })} />
          )}
          {error && <p className="k-err">{error}</p>}
        </Screen>
      )}

      {step.k === "saving" && <Screen title="Signing you in…" />}

      {step.k === "done-in" && (
        <Done title={`Thanks, ${draft.fullName.split(" ")[0]}. You're signed in.`}>
          {hostName ? `We've let ${hostName} know you're here.` : "Reception will be with you shortly."}{" "}
          {step.printed
            ? "Your badge is printing. Please wear it at all times."
            : step.printFailed
              ? "Your badge didn't print, so please ask reception for one."
              : "Please wear your badge at all times."}
          {step.badge && (
            <span className="k-badge">
              <img src={step.badge} alt="Your visitor badge" />
              {!step.printed && !isNativeApp() && (
                <button className="k-btn" onClick={() => printBadgeInBrowser(step.badge!)}>Print badge</button>
              )}
            </span>
          )}
        </Done>
      )}

      {step.k === "signout" && <SignOut onDone={(at) => setStep({ k: "done-out", at })} />}

      {step.k === "done-out" && (
        <Done title="Thank you for visiting">Signed out at {time(step.at)}. Please return your pass to reception.</Done>
      )}

      {printerOpen && <PrinterSettings siteName={site?.name} onClose={() => setPrinterOpen(false)} />}

      {confirmCancel && (
        <div className="k-modal">
          <div>
            <h2>Are you sure you want to cancel?</h2>
            <div className="k-actions split">
              <button className="k-btn" onClick={() => setConfirmCancel(false)}>No, keep going</button>
              <button className="k-btn primary" onClick={reset}>Yes, cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function back(step: Step, noticeCount: number, setStep: (s: Step) => void) {
  switch (step.k) {
    case "name":
    case "signout":
      return setStep({ k: "welcome" });
    case "expected":
    case "details":
      return setStep({ k: "name" });
    case "hosts":
    case "idphoto":
      return setStep({ k: "details" });
    case "notice":
      return setStep(step.i > 0 ? { k: "notice", i: step.i - 1 } : { k: "details" });
    case "photo":
      return setStep(noticeCount ? { k: "notice", i: noticeCount - 1 } : { k: "details" });
  }
}

function Screen({ title, children }: { title?: string; children?: ReactNode }) {
  return (
    <div className="k-screen">
      {title && <h1 className="k-title">{title}</h1>}
      {children}
    </div>
  );
}

function Field({ label, required, children }: { label: string; required?: boolean; children: ReactNode }) {
  return (
    <div className="k-field">
      <div className="k-field-head">
        <span>{label}</span>
        {required && <span className="k-mute">Required</span>}
      </div>
      {children}
    </div>
  );
}

function Done({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="k-done">
      <img src="/logo.png" alt="NCRi / CXAi" className="k-done-logo" />
      <div className="k-tick">✓</div>
      <h1>{title}</h1>
      <p>{children}</p>
    </div>
  );
}

function HostPicker({ hosts, onPick }: { hosts: KHost[]; onPick: (id: string) => void }) {
  const [q, setQ] = useState("");
  const shown = useMemo(() => hosts.filter((h) => h.full_name.toLowerCase().includes(q.trim().toLowerCase())), [hosts, q]);
  return (
    <Screen title="Who are you visiting?">
      <input className="k-input" autoFocus placeholder="Search by name" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="k-list">
        {shown.map((h) => (
          <button key={h.id} className="k-item" onClick={() => onPick(h.id)}>
            {h.full_name}
            {h.job_title && <small>{h.job_title}</small>}
          </button>
        ))}
        {!shown.length && <p className="k-mute">Nobody matches. Ask reception for help.</p>}
      </div>
    </Screen>
  );
}

function NoticeStep({ notice, signed, onSigned, onAccept }: { notice: KNotice; signed: boolean; onSigned: (b: Blob | null) => void; onAccept: () => void }) {
  return (
    <div className="k-screen notice">
      <h1 className="k-title center">{notice.title}</h1>
      <div className="k-notice-body">{notice.body}</div>
      {notice.requires_signature && <SignaturePad onChange={onSigned} />}
      <div className="k-actions">
        {notice.requires_signature && <span className="k-mute small">Sign your name in the box above</span>}
        <button className="k-btn primary" disabled={notice.requires_signature && !signed} onClick={onAccept}>
          {notice.requires_signature ? "I agree" : "Continue"}
        </button>
      </div>
    </div>
  );
}

function SignOut({ onDone }: { onDone: (at: string) => void }) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<SignedIn[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (q.trim().length < 2) {
      setRows([]);
      return;
    }
    const t = setTimeout(async () => {
      const { data, error } = await supabase.rpc("kiosk_signed_in", { q });
      setError(error ? errorText(error) : null);
      setRows((data as SignedIn[]) ?? []);
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  async function out(id: string) {
    setBusy(id);
    const { data, error } = await supabase.rpc("kiosk_sign_out", { p_id: id });
    setBusy(null);
    if (error) setError(errorText(error));
    else onDone(data as string);
  }

  return (
    <Screen>
      <input className="k-input big" autoFocus placeholder="Search for your name to sign out" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="k-list">
        {rows.map((r) => (
          <div key={r.id} className="k-item row">
            <span>
              {r.full_name}
              <small>Signed in at {time(r.signed_in_at)}</small>
            </span>
            <button className="k-btn danger" disabled={busy === r.id} onClick={() => out(r.id)}>
              Sign out
            </button>
          </div>
        ))}
        {q.trim().length >= 2 && !rows.length && <p className="k-mute">No one signed in matches that name.</p>}
      </div>
      {error && <p className="k-err">{error}</p>}
    </Screen>
  );
}

