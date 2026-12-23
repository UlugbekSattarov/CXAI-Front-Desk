import type { IdCheck } from "./names";
import type { Permission } from "./permissions";
import type { Welcome } from "./welcome";

export type Role = "admin" | "reception" | "kiosk";
export type VisitStatus = "expected" | "signed_in" | "signed_out" | "cancelled";

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  site_id: string | null;
  group_id: string | null;
  active: boolean;
  created_at: string;
}

export interface Site {
  id: string;
  name: string;
  address: string;
  timezone: string;
  welcome: Partial<Welcome>;
  id_required: boolean;
  active: boolean;
}

export interface UserGroup {
  id: string;
  name: string;
  description: string;
  permissions: Permission[];
  all_sites: boolean;
  is_default: boolean;
}

export interface Host {
  id: string;
  site_id: string;
  full_name: string;
  email: string;
  job_title: string;
  active: boolean;
}

export interface Notice {
  id: string;
  site_id: string;
  title: string;
  body: string;
  requires_signature: boolean;
  sort_order: number;
  active: boolean;
}

export interface Visit {
  id: string;
  site_id: string;
  status: VisitStatus;
  full_name: string;
  company: string;
  email: string;
  host_id: string | null;
  car_registration: string;
  photo_path: string | null;
  id_photo_path: string | null;
  signature_path: string | null;
  notices_accepted: { id: string; title: string; at: string }[];
  expected_at: string | null;
  signed_in_at: string | null;
  signed_out_at: string | null;
  notes: string;
  times_locked: boolean;
  protected: boolean;
  anonymised_at: string | null;
  source: "kiosk" | "dashboard" | "preregistration";
  host_notified_at: string | null;
  visitor_emailed_at: string | null;
  id_check: IdCheck;
  id_name: string;
  id_checked_at: string | null;
  created_at: string;
}

export interface AuditEntry {
  id: number;
  at: string;
  user_email: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  description: string;
  changes: Record<string, [unknown, unknown]> | null;
}

export const STATUS_LABEL: Record<VisitStatus, string> = {
  expected: "Pre-registered",
  signed_in: "Signed in",
  signed_out: "Signed out",
  cancelled: "Cancelled",
};

export const ID_LABEL: Record<IdCheck, string> = {
  none: "No ID photo taken",
  match: "Name matches the ID",
  mismatch: "Name doesn't match the ID",
  unreadable: "Couldn't read the name on the ID",
  verified: "ID confirmed by reception",
  rejected: "ID rejected by reception",
};

/** Visits where a person still needs to look at the ID. */
export const needsIdCheck = (v: Visit) => v.status === "signed_in" && (v.id_check === "mismatch" || v.id_check === "unreadable");
