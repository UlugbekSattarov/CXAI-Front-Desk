import { expect, test } from "@playwright/test";
import { backend, called, HQ, RECEPTION, TORONTO } from "./backend";

const visit = (o: object) => ({
  id: "00000000-0000-4000-8000-0000000000d1", site_id: HQ.id, status: "signed_in", full_name: "Jane Smith", company: "Acme", email: "", host_id: null,
  car_registration: "", photo_path: null, id_photo_path: null, signature_path: null, notices_accepted: [], expected_at: null, signed_in_at: new Date().toISOString(),
  signed_out_at: null, notes: "", times_locked: false, protected: false, anonymised_at: null, id_check: "none", id_name: "", id_checked_at: null, ...o,
});

test("reception sees which IDs need checking and confirms one", async ({ page }) => {
  const calls = await backend(page, { role: "reception", visits: [visit({ id_check: "mismatch", id_name: "JANET SMYTHE" })] });
  await page.goto("/visits");
  await page.getByText("check ID").click();
  await expect(page.getByText("Name doesn't match the ID")).toBeVisible();
  await expect(page.getByText("JANET SMYTHE")).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete" })).toHaveCount(0);
  await page.getByRole("button", { name: "ID is correct" }).click();
  await expect.poll(() => called(calls, "/visits").find((c) => c.method === "PATCH")?.body).toEqual({ id_check: "verified" });
});

test("people only see the pages their group allows", async ({ page }) => {
  await backend(page, { role: "reception", groups: [{ ...RECEPTION, permissions: ["people.manage"] }] });
  await page.goto("/visits");
  await expect(page).toHaveURL(/\/settings/);
  await expect(page.getByRole("button", { name: "People visitors can see" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Users" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Visits" })).toHaveCount(0);
});

test("an administrator switches site and edits its welcome screen", async ({ page }) => {
  const calls = await backend(page, { role: "admin", sites: [{ ...HQ }, { ...TORONTO }] });
  await page.goto("/settings?tab=sites");
  await page.getByRole("combobox", { name: "Site" }).selectOption({ label: "Toronto" });
  await page.getByLabel("Heading").fill("Hello Toronto");
  await page.getByLabel("Colour", { exact: true }).check();
  await expect(page.locator(".k-preview")).toContainText("Hello Toronto");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved. The tablet picks it up")).toBeVisible();
  const patch = called(calls, "/sites").find((c) => c.method === "PATCH")!;
  expect(patch.query.get("id")).toBe(`eq.${TORONTO.id}`);
  expect(patch.body.welcome).toMatchObject({ headline: "Hello Toronto", background: "colour" });
});

test("an administrator creates a site and a group", async ({ page }) => {
  const calls = await backend(page, { role: "admin", sites: [{ ...HQ }, { ...TORONTO }] });
  await page.goto("/settings?tab=sites");
  await page.getByRole("button", { name: "Create a site" }).click();
  const form = page.locator("form", { has: page.getByRole("heading", { name: "Create a site" }) });
  await form.getByLabel("Site name").fill("Toronto");
  await form.getByRole("button", { name: "Create" }).click();
  await expect.poll(() => called(calls, "create_site")[0]?.body).toMatchObject({ p_name: "Toronto", p_copy_from: HQ.id });
  await expect(page.getByRole("combobox", { name: "Site" }).first()).toHaveValue(TORONTO.id);

  await page.getByRole("button", { name: "User groups" }).click();
  await page.getByRole("button", { name: "Create a group" }).click();
  await page.getByLabel("Group name").fill("Security");
  await page.getByRole("checkbox", { name: /^Check photo IDs/ }).check();
  await page.getByRole("button", { name: "Save group" }).click();
  await expect.poll(() => called(calls, "/user_groups").find((c) => c.method === "POST")?.body).toMatchObject({ name: "Security", permissions: ["visits.view", "visits.id"], all_sites: false });
});

test("an administrator can open every page, and get back from the reception screen", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await backend(page, { role: "admin" });
  await page.goto("/");
  for (const [link, heading] of [["Pre-registrations", "Pre-registrations"], ["Evacuation", "Evacuation roll call"], ["Settings", "Settings"], ["Audit log", "Audit log"], ["Visits", /here's who is at/]] as const) {
    await page.getByRole("link", { name: link, exact: true }).click();
    await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
  }
  await page.getByRole("link", { name: "Reception screen" }).click();
  await expect(page.getByText("Please sign in here.")).toBeVisible();
  await page.getByRole("button", { name: /^Sign in/ }).click(); // the way out stays while a sign-in is open
  await page.getByRole("link", { name: "Dashboard" }).click();
  await expect(page).toHaveURL(/\/visits/);
  expect(errors).toEqual([]);
});

test("a tablet account only gets the reception screen, and can sign out in a browser window", async ({ page }) => {
  await backend(page, { role: "kiosk" });
  await page.goto("/settings");
  await expect(page).toHaveURL(/\/reception/);
  await expect(page.getByText("This tablet account can only open the reception screen.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Dashboard" })).toHaveCount(0);
  await page.getByRole("link", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Forgot password?" })).toBeVisible();
});

test("the sign-out link shows nothing extra on a tablet running full screen", async ({ page }) => {
  await page.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = (q) => (q.includes("display-mode") ? ({ matches: false } as MediaQueryList) : real(q));
  });
  await backend(page, { role: "kiosk" });
  await page.goto("/reception");
  await expect(page.getByText("Please sign in here.")).toBeVisible();
  await expect(page.getByRole("link")).toHaveCount(0);
});

test("signing in as an administrator opens the dashboard, even after a tablet account", async ({ page }) => {
  await backend(page, { role: "kiosk" });
  await page.goto("/reception");
  await page.getByRole("link", { name: "Sign out" }).click();
  await page.getByLabel("Email").fill("admin@cxai.test");
  await page.getByLabel("Password").fill("test-password");
  await page.unrouteAll();
  await backend(page, { role: "admin" });
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/visits/);
  await expect(page.getByRole("link", { name: "Settings" })).toBeVisible();
});
