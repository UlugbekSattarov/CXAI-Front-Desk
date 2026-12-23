import { useEffect, useMemo, useState } from "react";
import { useAuth } from "../lib/auth";
import { supabase, signedUrl } from "../lib/supabase";
import { ID_LABEL, STATUS_LABEL, needsIdCheck, type Host, type Visit, type VisitStatus } from "../lib/types";
import { DAY, addDays, date, dateTime, duration, errorText, fromDateInput, initials, startOfDay, time, toDateInput } from "../lib/format";
import { downloadCsv } from "../lib/csv";
import { useHosts, useVisits } from "./useVisits";
import VisitDrawer from "./VisitDrawer";
import NewVisit from "./NewVisit";

type Filter = "all" | VisitStatus;

export default function Timeline() {
  const { site, profile, can } = useAuth();
  const today = startOfDay(new Date());
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const toExclusive = addDays(to, 1);
  const isToday = from.getTime() === today.getTime() && to.getTime() === today.getTime();
  const { visits, loading, error } = useVisits(site?.id, from, toExclusive, { includeOnSite: isToday });
  const { hosts } = useHosts(site?.id);
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkMsg, setBulkMsg] = useState<string | null>(null);

  const hostName = (id: string | null) => hosts.find((h) => h.id === id)?.full_name ?? "";
  const notCancelled = visits.filter((v) => v.status !== "cancelled");
  const counts = {
    onSite: visits.filter((v) => v.status === "signed_in").length,
    total: notCancelled.filter((v) => v.signed_in_at).length,
    expected: visits.filter((v) => v.status === "expected").length,
    out: visits.filter((v) => v.status === "signed_out").length,
  };

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return visits.filter(
      (v) =>
        (filter === "all" || v.status === filter) &&
        (!s || [v.full_name, v.company, v.email, v.car_registration, hostName(v.host_id)].join(" ").toLowerCase().includes(s)),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visits, filter, q, hosts]);

  function setDay(d: Date) {
    setFrom(d);
    setTo(d);
    setSelected(new Set());
  }

  function exportCsv() {
    const rows: unknown[][] = [
      ["Name", "Company", "Email", "Visiting", "Car registration", "Status", "Expected", "Signed in", "Signed out", "Duration", "Notes", "Notices accepted", "Photo ID"],
      ...shown.map((v) => [
        v.full_name, v.company, v.email, hostName(v.host_id), v.car_registration, STATUS_LABEL[v.status],
        dateTime(v.expected_at), dateTime(v.signed_in_at), dateTime(v.signed_out_at),
        duration(v.signed_in_at, v.signed_out_at), v.notes, v.notices_accepted.map((n) => n.title).join("; "), ID_LABEL[v.id_check],
      ]),
    ];
    downloadCsv(`cxai-visits-${toDateInput(from)}${to > from ? "-to-" + toDateInput(to) : ""}.csv`, rows);
  }

  async function signOutSelected() {
    const ids = [...selected].filter((id) => visits.find((v) => v.id === id)?.status === "signed_in");
    if (!ids.length) return;
    const { error } = await supabase
      .from("visits")
      .update({ status: "signed_out", signed_out_at: new Date().toISOString() })
      .in("id", ids);
    setBulkMsg(error ? `Couldn't sign out: ${errorText(error)}` : `Signed out ${ids.length} ${ids.length === 1 ? "visitor" : "visitors"}.`);
    setSelected(new Set());
  }

  const allShownSelected = shown.length > 0 && shown.every((v) => selected.has(v.id));
  const openVisit = visits.find((v) => v.id === openId) ?? null;

  return (
    <>
      <div className="page-title">
        <div>
          <h1>
            Hi {profile?.full_name?.split(" ")[0] || "there"}, here's who is at {site?.name}
          </h1>
          <p className="muted" style={{ margin: "4px 0 0" }}>
            {isToday ? `Today, ${date(today)}` : from.getTime() === to.getTime() ? date(from) : `${date(from)} to ${date(to)}`}
          </p>
        </div>
        <div className="stats">
          <div className="stat hot"><b>{counts.onSite}</b><span>On site now</span></div>
          <div className="stat"><b>{counts.total}</b><span>Visitors</span></div>
          <div className="stat"><b>{counts.expected}</b><span>Expected</span></div>
          <div className="stat"><b>{counts.out}</b><span>Signed out</span></div>
        </div>
      </div>

      {from.getTime() === to.getTime() && (
        <DayTimeline day={from} visits={notCancelled} onOpen={setOpenId} loading={loading} />
      )}

      <div className="toolbar">
        <input type="search" placeholder="Search name, company, host, car" value={q} onChange={(e) => setQ(e.target.value)} style={{ minWidth: 220 }} />
        <button className="btn sm" onClick={() => setDay(addDays(from, -1))} aria-label="Previous day">‹</button>
        <button className="btn sm" onClick={() => setDay(today)}>Today</button>
        <button className="btn sm" onClick={() => setDay(addDays(from, 1))} aria-label="Next day">›</button>
        <input type="date" aria-label="From" value={toDateInput(from)} onChange={(e) => e.target.value && setFrom(fromDateInput(e.target.value))} />
        <span className="muted small">to</span>
        <input type="date" aria-label="To" value={toDateInput(to)} min={toDateInput(from)} onChange={(e) => e.target.value && setTo(fromDateInput(e.target.value))} />
        <span className="grow" />
        {can("visits.manage") && <button className="btn" disabled={!selected.size} onClick={signOutSelected}>Sign out selected</button>}
        <button className="btn" onClick={exportCsv} disabled={!shown.length}>Export CSV</button>
        {can("visits.manage") && <button className="btn primary" onClick={() => setAdding(true)}>New visit</button>}
      </div>

      <div className="row" style={{ marginBottom: 10 }}>
        <div className="chips">
          {(["all", "signed_in", "signed_out", "expected", "cancelled"] as Filter[]).map((f) => (
            <button key={f} className={`chip ${filter === f ? "on" : ""}`} onClick={() => setFilter(f)}>
              {f === "all" ? "All" : STATUS_LABEL[f]}
              <em>{f === "all" ? visits.length : visits.filter((v) => v.status === f).length}</em>
            </button>
          ))}
        </div>
        {bulkMsg && <span className="ok">{bulkMsg}</span>}
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th style={{ width: 36 }}>
                <input
                  type="checkbox"
                  aria-label="Select all"
                  checked={allShownSelected}
                  onChange={() => setSelected(allShownSelected ? new Set() : new Set(shown.map((v) => v.id)))}
                />
              </th>
              <th>Name</th>
              <th className="hide-sm">Visiting</th>
              <th>Signed in</th>
              <th>Signed out</th>
              <th className="hide-sm">Duration</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((v) => (
              <tr key={v.id} className="click" onClick={() => setOpenId(v.id)}>
                <td onClick={(e) => e.stopPropagation()}>
                  <input
                    type="checkbox"
                    aria-label={`Select ${v.full_name}`}
                    checked={selected.has(v.id)}
                    onChange={() => {
                      const s = new Set(selected);
                      if (s.has(v.id)) s.delete(v.id);
                      else s.add(v.id);
                      setSelected(s);
                    }}
                  />
                </td>
                <td>
                  <div className="who">
                    <Avatar visit={v} />
                    <div>
                      <strong>{v.full_name}</strong>
                      {v.protected && <span className="tag">protected</span>}
                      {needsIdCheck(v) && <span className="tag warn" title={ID_LABEL[v.id_check]}>check ID</span>}
                      {v.times_locked && <span className="tag">times locked</span>}
                      <small>{v.company}</small>
                    </div>
                  </div>
                </td>
                <td className="hide-sm">{hostName(v.host_id)}</td>
                <td className="t">
                  {v.signed_in_at ? time(v.signed_in_at) : v.expected_at ? <span className="muted">expected {time(v.expected_at)}</span> : ""}
                  {!isToday && v.signed_in_at && <div className="muted small">{date(v.signed_in_at)}</div>}
                </td>
                <td className="t">{time(v.signed_out_at)}</td>
                <td className="t hide-sm">{duration(v.signed_in_at, v.signed_out_at)}</td>
                <td><span className={`badge ${v.status}`}>{STATUS_LABEL[v.status]}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!shown.length && (
          <div className="empty">
            {loading ? "Loading visits…" : error ? `Couldn't load visits: ${error}` : "No visitor activity here yet. Sign-ins from the reception tablet appear as they happen."}
          </div>
        )}
      </div>

      {openVisit && <VisitDrawer visit={openVisit} hosts={hosts} onClose={() => setOpenId(null)} />}
      {adding && <NewVisit hosts={hosts} mode="sign-in" onClose={() => setAdding(false)} />}
    </>
  );
}

export function Avatar({ visit }: { visit: Visit }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    signedUrl(visit.photo_path).then((u) => live && setUrl(u));
    return () => {
      live = false;
    };
  }, [visit.photo_path]);
  return <span className="avatar">{url ? <img src={url} alt="" /> : initials(visit.full_name)}</span>;
}

function DayTimeline({ day, visits, onOpen, loading }: { day: Date; visits: Visit[]; onOpen: (id: string) => void; loading: boolean }) {
  const now = Date.now();
  const dayStart = day.getTime();
  const isToday = startOfDay(now).getTime() === dayStart;
  const rows = visits
    .filter((v) => v.signed_in_at || v.expected_at)
    .sort((a, b) => +new Date(a.signed_in_at ?? a.expected_at!) - +new Date(b.signed_in_at ?? b.expected_at!));
  let h0 = 7;
  let h1 = 19;
  for (const v of rows) {
    const a = new Date(v.signed_in_at ?? v.expected_at!);
    const end = v.signed_out_at ? new Date(v.signed_out_at) : v.status === "signed_in" && isToday ? new Date(now) : a;
    if (a.getTime() >= dayStart) h0 = Math.min(h0, a.getHours());
    if (end.getTime() < dayStart + DAY) h1 = Math.max(h1, Math.min(24, end.getHours() + 1));
  }
  if (isToday) h1 = Math.max(h1, Math.min(24, new Date(now).getHours() + 1));
  const t0 = dayStart + h0 * 3_600_000;
  const span = (h1 - h0) * 3_600_000;
  const pct = (t: number) => Math.max(0, Math.min(100, ((t - t0) / span) * 100));
  const step = h1 - h0 > 12 ? 2 : 1;
  const ticks: number[] = [];
  for (let h = h0; h <= h1; h += step) ticks.push(h);
  const grid = ticks.map((h) => <div key={h} className="tl-grid" style={{ left: `${pct(dayStart + h * 3_600_000)}%` }} />);

  return (
    <div className="panel" style={{ marginBottom: 4 }}>
      {rows.length ? (
        <>
          <div className="tl-head">
            <span />
            <div className="tl-ticks">
              {ticks.map((h) => (
                <span key={h} style={{ left: `${pct(dayStart + h * 3_600_000)}%` }}>{String(h % 24).padStart(2, "0")}:00</span>
              ))}
            </div>
          </div>
          {rows.slice(0, 40).map((v) => {
            const a = new Date(v.signed_in_at ?? v.expected_at!).getTime();
            const b = v.signed_out_at
              ? new Date(v.signed_out_at).getTime()
              : v.status === "signed_in"
                ? (isToday ? now : dayStart + DAY)
                : a + 30 * 60_000;
            const left = pct(a);
            return (
              <div key={v.id} className="tl-row" onClick={() => onOpen(v.id)}>
                <div className="tl-name" title={v.full_name}>{v.full_name}</div>
                <div className="tl-track">
                  {grid}
                  <div className={`tl-bar ${v.status}`} style={{ left: `${left}%`, width: `${Math.max(0.6, pct(b) - left)}%` }} />
                  {isToday && <div className="tl-now" style={{ left: `${pct(now)}%` }} />}
                </div>
              </div>
            );
          })}
          {rows.length > 40 && <p className="muted small">Showing the first 40 of {rows.length}. The list below has everyone.</p>}
        </>
      ) : (
        <div className="empty">{loading ? "Loading…" : "Nobody has signed in on this day yet."}</div>
      )}
    </div>
  );
}

export type { Host };
