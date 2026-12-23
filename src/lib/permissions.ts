import type { Profile, UserGroup } from "./types";

export const PERMISSIONS = [
  ["visits.view", "See visits", "The visit list, timeline and evacuation roll call"],
  ["visits.manage", "Sign visitors in and out", "Also add notes and print badges"],
  ["visits.preregister", "Pre-register visitors", "Add and cancel expected visits"],
  ["visits.id", "Check photo IDs", "See ID photos, and confirm or reject the name"],
  ["visits.edit", "Edit visit details", "Names, companies and times, plus locking and protecting"],
  ["visits.delete", "Delete and anonymise visits", "Can't be undone"],
  ["people.manage", "Manage people visitors can see", "The list on the tablet"],
  ["notices.manage", "Manage notices", "Health & Safety and disclaimer texts"],
  ["sites.manage", "Manage sites and welcome screens", "Creating a site also needs access to all sites"],
  ["audit.view", "See the audit log", "Also needs access to all sites"],
] as const;

export type Permission = (typeof PERMISSIONS)[number][0];

/** The database enforces the same rules; this only decides what to show. */
export function can(profile: Profile | null, group: UserGroup | null, p: Permission): boolean {
  if (!profile?.active) return false;
  if (profile.role === "admin") return true;
  return profile.role === "reception" && !!group?.permissions.includes(p);
}

/** Ticks or unticks a permission. Other visit rights make no sense without seeing visits. */
export function togglePermission(list: Permission[], p: Permission, on: boolean): Permission[] {
  const next = new Set(list);
  if (on) {
    next.add(p);
    if (p.startsWith("visits.")) next.add("visits.view");
  } else {
    next.delete(p);
    if (p === "visits.view") for (const x of next) if (x.startsWith("visits.")) next.delete(x);
  }
  return PERMISSIONS.map(([k]) => k).filter((k) => next.has(k));
}
