import { useEffect, useState } from "react";
import { badgePrinter, printBadge, type FoundPrinter } from "../lib/badge";

// Badge printer set-up for the Android app. Opened by tapping the clock on
// the welcome screen five times, so visitors don't stumble into it.
export default function PrinterSettings({ siteName, onClose }: { siteName?: string; onClose: () => void }) {
  const p = badgePrinter();
  const [host, setHost] = useState("");
  const [twoColour, setTwoColour] = useState(true);
  const [found, setFound] = useState<FoundPrinter[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    p?.getSettings().then((s) => {
      setHost(s.host);
      setTwoColour(s.twoColour);
    });
  }, [p]);

  if (!p) {
    return (
      <div className="k-modal">
        <div>
          <h2>Badge printer</h2>
          <p className="k-mute">Printing straight to the label printer works in the CXAI Front Desk Android app.</p>
          <button className="k-btn" onClick={onClose}>Close</button>
        </div>
      </div>
    );
  }

  async function find() {
    setBusy("Looking for printers on this Wi-Fi…");
    setMsg(null);
    try {
      const r = await p!.discover();
      setFound(r.printers);
      if (r.printers.length === 1) setHost(r.printers[0].host);
    } catch (e) {
      setMsg({ ok: false, text: String((e as Error).message ?? e) });
    }
    setBusy(null);
  }

  async function save() {
    await p!.setSettings({ host: host.trim(), twoColour });
    setMsg({ ok: true, text: "Saved." });
  }

  async function test() {
    setBusy("Printing a test badge…");
    setMsg(null);
    try {
      await p!.setSettings({ host: host.trim(), twoColour });
      await printBadge({
        visitId: "test",
        fullName: "Test Visitor",
        company: "CXAI Front Desk",
        hostName: "Reception",
        siteName,
        signedInAt: new Date(),
        photoUrl: "/icon.png",
      });
      setMsg({ ok: true, text: "Sent. A badge should come out of the printer now." });
    } catch (e) {
      setMsg({ ok: false, text: String((e as Error).message ?? e) });
    }
    setBusy(null);
  }

  return (
    <div className="k-modal">
      <div className="k-printer">
        <h2>Badge printer</h2>
        <p className="k-mute small">Brother QL label printer on the same Wi-Fi as this tablet.</p>

        <button className="k-btn" onClick={find} disabled={!!busy}>Find printers</button>
        {found && (
          <div className="k-list">
            {found.length === 0 && <p className="k-mute small">None found. Type the printer's IP address below instead.</p>}
            {found.map((f) => (
              <button key={f.host} className={`k-item${f.host === host ? "" : " ghost"}`} onClick={() => setHost(f.host)}>
                {f.name}
                <small>{f.host}</small>
              </button>
            ))}
          </div>
        )}

        <label className="k-field">
          <span className="k-field-head">Printer IP address</span>
          <input className="k-input" inputMode="decimal" placeholder="192.168.1.50" value={host} onChange={(e) => setHost(e.target.value)} />
        </label>

        <label className="k-check">
          <input type="checkbox" checked={twoColour} onChange={(e) => setTwoColour(e.target.checked)} />
          Black and red labels (DK-22251 roll)
        </label>

        {busy && <p className="k-mute small">{busy}</p>}
        {msg && <p className={msg.ok ? "k-ok" : "k-err"}>{msg.text}</p>}

        <div className="k-actions split">
          <button className="k-btn" onClick={onClose}>Close</button>
          <span className="row">
            <button className="k-btn" onClick={test} disabled={!host.trim() || !!busy}>Test print</button>{" "}
            <button className="k-btn primary" onClick={save} disabled={!!busy}>Save</button>
          </span>
        </div>
      </div>
    </div>
  );
}
