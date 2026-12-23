import { describe, expect, it } from "vitest";
import { toCsv } from "./csv";
import { duration, fromDateInput, initials, toDateInput } from "./format";
import { can, togglePermission } from "./permissions";
import { needsLightText, welcomeOf, WELCOME_DEFAULTS } from "./welcome";
import type { Profile, UserGroup } from "./types";

describe("CSV export", () => {
  it("quotes text and disarms spreadsheet formulas", () => {
    expect(toCsv([["a,b", 'say "hi"', "=1+1", null]])).toBe(`"a,b","say ""hi""",'=1+1,`);
  });
});

describe("dates", () => {
  it("round-trips a local date", () => expect(toDateInput(fromDateInput("2026-02-28"))).toBe("2026-02-28"));
  it("describes a duration", () => {
    expect(duration("2026-01-01T10:00:00Z", "2026-01-01T11:05:00Z")).toBe("1h 5m");
    expect(duration("2026-01-01T10:00:00Z", "2026-01-01T09:00:00Z")).toBe("");
  });
  it("makes initials", () => expect(initials("jane marie smith")).toBe("JM"));
});

describe("permissions", () => {
  const who = (role: string, active = true) => ({ role, active }) as Profile;
  const group = { permissions: ["visits.view"] } as UserGroup;
  it("gives administrators everything and tablets nothing", () => {
    expect(can(who("admin"), null, "sites.manage")).toBe(true);
    expect(can(who("kiosk"), group, "visits.view")).toBe(false);
  });
  it("follows the group, unless the account is blocked", () => {
    expect(can(who("reception"), group, "visits.view")).toBe(true);
    expect(can(who("reception"), group, "visits.edit")).toBe(false);
    expect(can(who("admin", false), null, "visits.view")).toBe(false);
  });
  it("keeps 'see visits' in step with the other visit rights", () => {
    expect(togglePermission([], "visits.edit", true)).toEqual(["visits.view", "visits.edit"]);
    expect(togglePermission(["visits.view", "visits.edit", "people.manage"], "visits.view", false)).toEqual(["people.manage"]);
  });
});

describe("welcome screen", () => {
  it("uses the defaults for a site that hasn't been changed", () => expect(welcomeOf({ welcome: {} })).toEqual(WELCOME_DEFAULTS));
  it("ignores a bad colour, blank buttons and a missing picture", () => {
    const w = welcomeOf({ welcome: { colour: "red;}", signIn: " ", background: "image" } });
    expect(w).toMatchObject({ colour: WELCOME_DEFAULTS.colour, signIn: "Sign in", background: "plain" });
  });
  it("picks readable text", () => {
    expect(needsLightText("#0b2a3a")).toBe(true);
    expect(needsLightText("#ffe08a")).toBe(false);
  });
});
