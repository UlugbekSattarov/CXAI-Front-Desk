import { useMemo, useState } from "react";
import { useAuth } from "../lib/auth";
import { addDays, date, startOfDay, time, toDateInput, fromDateInput } from "../lib/format";
import { useHosts, useVisits } from "./useVisits";
import VisitDrawer from "./VisitDrawer";
import NewVisit from "./NewVisit";

export default function PreRegistrations() {
  const { site, can } = useAuth();
  const today = startOfDay(new Date());
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(addDays(today, 7));
  const { visits, loading } = useVisits(site?.id, from, addDays(to, 1));
  const { hosts } = useHosts(site?.id);
  const [q, setQ] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const expected = useMemo(() => {
    const s = q.trim().toLowerCase();
    return visits
      .filter((v) => v.status === "expected" && v.expected_at)
      .filter((v) => !s || [v.full_name, v.company, v.email].join(" ").toLowerCase().includes(s))
      .sort((a, b) => +new Date(a.expected_at!) - +new Date(b.expected_at!));
  }, [visits, q]);
  const todayCount = expected.filter((v) => startOfDay(new Date(v.expected_at!)).getTime() === today.getTime()).length;
  const hostName = (id: string | null) => hosts.find((h) => h.id === id)?.full_name ?? "";
  const open = visits.find((v) => v.id === openId);

  return (
    <>
      <div className="page-title">
        <div>
          <h1>Pre-registrations</h1>
          <p className="muted" style={{ margin: "4px 0 0" }}>Visitors you're expecting. They sign in faster at the tablet.</p>
        </div>
        <div className="stats"><div className="stat hot"><b>{todayCount}</b><span>Expected today</span></div></div>
      </div>
      <div className="toolbar">
        <input type="search" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
        <input type="date" aria-label="From" value={toDateInput(from)} onChange={(e) => e.target.value && setFrom(fromDateInput(e.target.value))} />
        <span className="muted small">to</span>
        <input type="date" aria-label="To" value={toDateInput(to)} onChange={(e) => e.target.value && setTo(fromDateInput(e.target.value))} />
        <span className="grow" />
        {(can("visits.preregister") || can("visits.manage")) && <button className="btn primary" onClick={() => setAdding(true)}>Pre-register</button>}
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Name</th><th>Visiting</th><th>Date</th><th>Arrival time</th></tr></thead>
          <tbody>
            {expected.map((v) => (
              <tr key={v.id} className="click" onClick={() => setOpenId(v.id)}>
                <td><strong>{v.full_name}</strong><div className="muted small">{v.company}</div></td>
                <td>{hostName(v.host_id)}</td>
                <td className="t">{date(v.expected_at)}</td>
                <td className="t">{time(v.expected_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!expected.length && <div className="empty">{loading ? "Loading…" : "There are no pre-registered visitors in these dates."}</div>}
      </div>
      {open && <VisitDrawer visit={open} hosts={hosts} onClose={() => setOpenId(null)} />}
      {adding && <NewVisit hosts={hosts} mode="pre-register" onClose={() => setAdding(false)} />}
    </>
  );
}
