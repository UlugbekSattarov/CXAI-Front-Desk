import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import type { Host, Visit } from "../lib/types";

/** Visits whose sign-in (or expected) time falls between from and to, kept live. */
export function useVisits(siteId: string | undefined, from: Date, to: Date, opts: { includeOnSite?: boolean } = {}) {
  const [visits, setVisits] = useState<Visit[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const fromIso = from.toISOString();
  const toIso = to.toISOString();

  const load = useCallback(async () => {
    if (!siteId) return;
    const range = `and(signed_in_at.gte.${fromIso},signed_in_at.lt.${toIso}),and(signed_in_at.is.null,expected_at.gte.${fromIso},expected_at.lt.${toIso})`;
    const filter = opts.includeOnSite ? `${range},status.eq.signed_in` : range;
    const { data, error } = await supabase
      .from("visits")
      .select("*")
      .eq("site_id", siteId)
      .or(filter)
      .order("signed_in_at", { ascending: false, nullsFirst: false })
      .limit(2000);
    setError(error ? error.message : null);
    setVisits((data as Visit[]) ?? []);
    setLoading(false);
  }, [siteId, fromIso, toIso, opts.includeOnSite]);

  useEffect(() => {
    load();
    if (!siteId) return;
    let t: number | undefined;
    const ch = supabase
      .channel(`visits-${fromIso}-${toIso}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "visits", filter: `site_id=eq.${siteId}` }, () => {
        clearTimeout(t);
        t = window.setTimeout(load, 300);
      })
      .subscribe();
    return () => {
      clearTimeout(t);
      supabase.removeChannel(ch);
    };
  }, [load, siteId, fromIso, toIso]);

  return { visits, loading, error, reload: load };
}

export function useHosts(siteId: string | undefined) {
  const [hosts, setHosts] = useState<Host[]>([]);
  const load = useCallback(async () => {
    if (!siteId) return;
    const { data } = await supabase.from("hosts").select("*").eq("site_id", siteId).order("full_name");
    setHosts((data as Host[]) ?? []);
  }, [siteId]);
  useEffect(() => {
    load();
  }, [load]);
  return { hosts, reload: load };
}
