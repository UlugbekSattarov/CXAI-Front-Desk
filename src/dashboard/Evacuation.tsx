import { useState } from "react";
import { useAuth } from "../lib/auth";
import { addDays, dateTime, startOfDay, time } from "../lib/format";
import { useHosts, useVisits } from "./useVisits";
import { Avatar } from "./Timeline";

/** Everyone signed in right now, for a fire roll call. Ticks stay on this screen only. */
export default function Evacuation() {
  const { site } = useAuth();
  const today = startOfDay(new Date());
  const { visits, loading } = useVisits(site?.id, today, addDays(today, 1), { includeOnSite: true });
  const { hosts } = useHosts(site?.id);
  const [safe, setSafe] = useState<Set<string>>(new Set());
  const onSite = visits.filter((v) => v.status === "signed_in").sort((a, b) => a.full_name.localeCompare(b.full_name));
  const hostName = (id: string | null) => hosts.find((h) => h.id === id)?.full_name ?? "";

  return (
    <>
      <div className="page-title">
        <div>
          <h1>Evacuation roll call</h1>
          <p className="muted" style={{ margin: "4px 0 0" }}>
            {site?.name} · visitors signed in as of {dateTime(new Date().toISOString())}
          </p>
        </div>
        <div className="stats">
          <div className="stat hot"><b>{onSite.length}</b><span>On site</span></div>
          <div className="stat"><b>{safe.size}</b><span>Accounted for</span></div>
          <div className="stat"><b>{onSite.length - safe.size}</b><span>Missing</span></div>
        </div>
      </div>
      <div className="row no-print" style={{ marginBottom: 12 }}>
        <button className="btn dark" onClick={() => window.print()}>Print list</button>
        <button className="btn" onClick={() => setSafe(new Set())}>Clear ticks</button>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th style={{ width: 70 }}>Safe</th><th>Name</th><th>Company</th><th>Visiting</th><th>Signed in</th></tr></thead>
          <tbody>
            {onSite.map((v) => (
              <tr key={v.id}>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`${v.full_name} is safe`}
                    style={{ width: 22, height: 22 }}
                    checked={safe.has(v.id)}
                    onChange={() => {
                      const s = new Set(safe);
                      if (s.has(v.id)) s.delete(v.id);
                      else s.add(v.id);
                      setSafe(s);
                    }}
                  />
                </td>
                <td><div className="who"><Avatar visit={v} /><strong>{v.full_name}</strong></div></td>
                <td>{v.company}</td>
                <td>{hostName(v.host_id)}</td>
                <td className="t">{time(v.signed_in_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!onSite.length && <div className="empty">{loading ? "Loading…" : "No visitors are signed in right now."}</div>}
      </div>
    </>
  );
}
