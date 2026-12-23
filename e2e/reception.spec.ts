import { expect, test, type Page } from "@playwright/test";
import { backend, called, HOST, HQ } from "./backend";

const KNOWN = { kind: "returning", id: "00000000-0000-4000-8000-0000000000c1", full_name: "Jane Smith", company: "Acme", host_id: HOST.id, email_hint: "j***@acme.com", last_visit: "2026-11-03T15:00:00Z" };

async function start(page: Page, name = "Jane Smith") {
  await page.goto("/reception");
  await page.getByRole("button", { name: /^Sign in/ }).click();
  await page.getByLabel("Your full name").fill(name);
  await page.getByRole("button", { name: "Continue" }).click();
}
async function finish(page: Page) {
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Take photo" }).click();
  await page.getByRole("button", { name: "Finish signing in" }).click();
  await expect(page.getByText("Thanks, Jane. You're signed in.")).toBeVisible({ timeout: 25_000 });
}

test("a returning visitor confirms who they are and skips typing", async ({ page }) => {
  const calls = await backend(page, { role: "kiosk", people: [KNOWN] });
  await start(page);
  await expect(page.getByRole("heading", { name: "Are you this person?" })).toBeVisible();
  await expect(page.getByText("Acme · j***@acme.com")).toBeVisible();
  await page.getByRole("button", { name: "Yes, that's me" }).click();
  await expect(page.getByPlaceholder("We'll use j***@acme.com")).toBeVisible();
  await expect(page.getByText("Sam Host")).toBeVisible();
  await finish(page);
  expect(called(calls, "kiosk_sign_in")[0]!.body).toMatchObject({ p_known_id: KNOWN.id, p_expected_id: null, p_company: "Acme", p_email: "", p_id_check: "none" });
});

test("a pre-registered visitor signs in on their booking", async ({ page }) => {
  const calls = await backend(page, { role: "kiosk", people: [{ ...KNOWN, kind: "expected", last_visit: null }] });
  await start(page);
  await expect(page.getByText("Expected today, visiting Sam Host")).toBeVisible();
  await page.getByRole("button", { name: "Yes, that's me" }).click();
  await finish(page);
  expect(called(calls, "kiosk_sign_in")[0]!.body).toMatchObject({ p_expected_id: KNOWN.id, p_known_id: KNOWN.id });
});

test("saying no, or going back, leaves nothing filled in", async ({ page }) => {
  await backend(page, { role: "kiosk", people: [KNOWN] });
  await start(page);
  await page.getByRole("button", { name: "Yes, that's me" }).click();
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "No, that's not me" }).click();
  await expect(page.locator("input[autocomplete=organization]")).toHaveValue("");
  await expect(page.getByText("Choose a person")).toBeVisible();
});

for (const [name, check, text] of [
  ["Jane Smith", "match", "Your name matches your ID"],
  ["Jane Wilson", "unreadable", "reception will check your ID"],
] as const) {
  test(`reads the ID photo on the tablet: ${check}`, async ({ page }) => {
    test.setTimeout(60_000);
    const outside: string[] = [];
    page.on("request", (r) => {
      if (!/localhost|supabase\.co|^(blob|data):/.test(r.url())) outside.push(r.url());
    });
    const calls = await backend(page, { role: "kiosk", sites: [{ ...HQ, id_required: true }], people: [{ ...KNOWN, full_name: name }] });
    await start(page, name);
    await page.getByRole("button", { name: "Yes, that's me" }).click();
    await expect(page.getByRole("button", { name: "Continue" })).toBeDisabled(); // this site requires an ID
    await page.getByRole("button", { name: /Take a photo of your ID/ }).click();
    await page.getByRole("button", { name: "Take photo of ID" }).click();
    await expect(page.getByText(text)).toBeVisible({ timeout: 40_000 });
    await finish(page);
    expect(called(calls, "kiosk_sign_in")[0]!.body.p_id_check).toBe(check);
    expect(outside).toEqual([]); // the ID never leaves our own site and database
  });
}

test("shows the site's own welcome screen", async ({ page }) => {
  await backend(page, { role: "kiosk", sites: [{ ...HQ, welcome: { headline: "Bienvenue", signIn: "Arrivée", background: "colour", colour: "#ffe08a" } }] });
  await page.goto("/reception");
  await expect(page.getByText("Bienvenue")).toBeVisible();
  await expect(page.getByRole("button", { name: /Arrivée/ })).toBeVisible();
  await expect(page.locator(".k-welcome")).toHaveCSS("background-color", "rgb(255, 224, 138)");
});

test("a failed save can be tried again without sending the photo twice", async ({ page }) => {
  const calls = await backend(page, { role: "kiosk", people: [KNOWN], failSignInOnce: true });
  await start(page);
  await page.getByRole("button", { name: "Yes, that's me" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Take photo" }).click();
  await page.getByRole("button", { name: "Finish signing in" }).click();
  await expect(page.getByText("Sorry, that didn't save")).toBeVisible();
  await page.getByRole("button", { name: "Finish signing in" }).click();
  await expect(page.getByText("Thanks, Jane. You're signed in.")).toBeVisible({ timeout: 25_000 });
  const uploads = calls.filter((c) => c.path.includes("/object/visit-files/"));
  expect(uploads).toHaveLength(1);
  expect(uploads[0]!.path).toContain(called(calls, "kiosk_sign_in")[1]!.body.p_photo_path);
});

test("picks up a new version of the site between visitors, never during a sign-in", async ({ page }) => {
  await backend(page, { role: "kiosk" });
  let live: string | null = null;
  await page.route("**/version.txt", (r) => (live ? r.fulfill({ body: live }) : r.continue()));
  let loads = 0;
  page.on("load", () => loads++);
  const cancel = async () => {
    await page.getByRole("button", { name: "Cancel" }).click();
    const checked = page.waitForResponse("**/version.txt");
    await page.getByRole("button", { name: "Yes, cancel" }).click();
    await checked;
  };
  await start(page);
  await cancel();
  await expect(page.getByText("Please sign in here.")).toBeVisible();
  expect(loads).toBe(1); // same version: nothing happens
  live = "f".repeat(40);
  await page.getByRole("button", { name: /^Sign in/ }).click();
  expect(loads).toBe(1);
  await cancel();
  await expect.poll(() => loads).toBe(2);
});
