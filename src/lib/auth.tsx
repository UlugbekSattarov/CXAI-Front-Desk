import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { can as check, type Permission } from "./permissions";
import type { Profile, Site, UserGroup } from "./types";

interface AuthState {
  loading: boolean;
  session: Session | null;
  profile: Profile | null;
  group: UserGroup | null;
  /** Every site this person may see. */
  sites: Site[];
  /** The site the dashboard is showing. */
  site: Site | null;
  /** The site this account belongs to. The reception screen always uses this one. */
  homeSite: Site | null;
  allSites: boolean;
  can: (p: Permission) => boolean;
  chooseSite: (id: string) => void;
  refresh: () => Promise<void>;
}

const Ctx = createContext<AuthState>({
  loading: true, session: null, profile: null, group: null, sites: [], site: null, homeSite: null,
  allSites: false, can: () => false, chooseSite: () => {}, refresh: async () => {},
});
const CHOSEN = "frontdesk.site";

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [group, setGroup] = useState<UserGroup | null>(null);
  const [sites, setSites] = useState<Site[]>([]);
  const [chosen, setChosen] = useState(() => localStorage.getItem(CHOSEN));
  const [loading, setLoading] = useState(true);

  async function load(s: Session | null) {
    setSession(s);
    if (!s) {
      setProfile(null);
      setGroup(null);
      setSites([]);
      setLoading(false);
      return;
    }
    const [{ data: p }, { data: st }, { data: g }] = await Promise.all([
      supabase.from("profiles").select("*").eq("id", s.user.id).maybeSingle(),
      supabase.from("sites").select("*").order("created_at"),
      supabase.from("user_groups").select("*"),
    ]);
    const prof = (p as Profile) ?? null;
    const groups = (g as UserGroup[]) ?? [];
    setProfile(prof);
    setGroup(groups.find((x) => (prof?.group_id ? x.id === prof.group_id : x.is_default)) ?? null);
    setSites((st as Site[]) ?? []);
    setLoading(false);
  }

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => load(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED") load(s);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const can = useCallback((p: Permission) => check(profile, group, p), [profile, group]);
  const value = useMemo<AuthState>(() => {
    const homeSite = sites.find((s) => s.id === profile?.site_id) ?? sites[0] ?? null;
    return {
      loading, session, profile, group, sites, homeSite, can,
      site: sites.find((s) => s.id === chosen) ?? homeSite,
      allSites: profile?.role === "admin" || !!group?.all_sites,
      chooseSite: (id) => {
        localStorage.setItem(CHOSEN, id);
        setChosen(id);
      },
      refresh: () => load(session),
    };
  }, [loading, session, profile, group, sites, chosen, can]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
