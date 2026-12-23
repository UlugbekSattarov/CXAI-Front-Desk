import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import type { AuditEntry } from "../lib/types";
import { addDays, dateTime, fromDateInput, startOfDay, toDateInput } from "../lib/format";

const FIELD: Record<string, string> = {
  full_name: "name", company: "company", email: "email", host_id: "host", car_registration: "car",
  signed_in_at: "sign-in time", signed_out_at: "sign-out time", status: "status", notes: "notes",
  times_locked: "times locked", protected: "protected", expected_at: "expected time", id_check: "ID check", id_name: "name on ID",
};

export default function AuditLog() {
  const today = startOfDay(new Date());
  const [from, setFrom] = useState(addDays(today, -6));
  const [to, setTo] = useState(today);
  const [rows, setRows] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    supabase
      .from("audit_log")
      .select("*")
      .gte("at", from.toISOString())
      .lt("at", addDays(to, 1).toISOString())
      .order("at", { ascending: false })
      .limit(1000)
      .then(({ data }) => {
        setRows((data as AuditEntry[]) ?? []);
        setLoading(false);
      });
  }, [from, to]);

  return (
    <>
      <div className="page-title">
        <div>
          <h1>Audit log</h1>
          <p className="muted" style={{ margin: "4px 0 0" }}>Every change to visits, people, notices and users, and who made it.</p>
        </div>
      </div>
      <div className="toolbar">
        <input type="date" aria-label="From" value={toDateInput(from)} onChange={(e) => e.target.value && setFrom(fromDateInput(e.target.value))} />
        <span className="muted small">to</span>
        <input type="date" aria-label="To" value={toDateInput(to)} onChange={(e) => e.target.value && setTo(fromDateInput(e.target.value))} />
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Date</th><th>User</th><th>Action</th><th>Description</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="t">{dateTime(r.at)}</td>
                <td>{r.user_email ?? "Reception tablet or system"}</td>
                <td>{r.action} {r.entity !== "visit" && <span className="muted">{r.entity}</span>}</td>
                <td>
                  {r.description}
                  {r.changes && (
                    <div className="muted small">
                      Changed {Object.keys(r.changes).map((k) => FIELD[k] ?? k.replace(/_/g, " ")).join(", ")}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <div className="empty">{loading ? "Loading…" : "No changes in these dates."}</div>}
      </div>
    </>
  );
}
