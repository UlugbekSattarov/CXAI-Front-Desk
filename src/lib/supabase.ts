import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const configured = Boolean(url && key);

export const supabase = createClient(url || "https://example.supabase.co", key || "missing-key", {
  auth: { persistSession: true, autoRefreshToken: true },
});

export const BUCKET = "visit-files";

export async function signedUrl(path: string | null | undefined): Promise<string | null> {
  if (!path) return null;
  const { data } = await supabase.storage.from(BUCKET).createSignedUrl(path, 600);
  return data?.signedUrl ?? null;
}

export const SITE_ASSETS = "site-assets";
export const siteAssetUrl = (path: string) => supabase.storage.from(SITE_ASSETS).getPublicUrl(path).data.publicUrl;
