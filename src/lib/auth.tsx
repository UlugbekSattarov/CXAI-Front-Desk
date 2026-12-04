import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import type { Profile, Site } from "./types";

interface AuthState {
  loading: boolean;
  session: Session | null;
  profile: Profile | null;
  site: Site | null;
  refresh: () => Promise<void>;
}

const Ctx = createContext<AuthState>({ loading: true, session: null, profile: null, site: null, refresh: async () => {} });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [site, setSite] = useState<Site | null>(null);
  const [loading, setLoading] = useState(true);

  async function load(s: Session | null) {
    setSession(s);
    if (!s) {
      setProfile(null);
      setSite(null);
      setLoading(false);
      return;
    }
    const { data: p } = await supabase.from("profiles").select("*").eq("id", s.user.id).maybeSingle();
    setProfile((p as Profile) ?? null);
    const siteQuery = p?.site_id
      ? supabase.from("sites").select("*").eq("id", p.site_id).maybeSingle()
      : supabase.from("sites").select("*").order("created_at").limit(1).maybeSingle();
    const { data: st } = await siteQuery;
    setSite((st as Site) ?? null);
    setLoading(false);
  }

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => load(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED") load(s);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  return (
    <Ctx.Provider value={{ loading, session, profile, site, refresh: () => load(session) }}>{children}</Ctx.Provider>
  );
}

export const useAuth = () => useContext(Ctx);
