import { expect, test } from "@playwright/test";
import { backend, called } from "./backend";
import { cameraArgs, ID_BACK } from "../playwright.config";

test.use({ launchOptions: { args: cameraArgs(ID_BACK) } });

test("a licence barcode with a different name is flagged for reception", async ({ page }) => {
  const calls = await backend(page, { role: "kiosk" });
  await page.goto("/reception");
  await page.getByRole("button", { name: /^Sign in/ }).click();
  await page.getByLabel("Your full name").fill("Bob Jones");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.locator("input[autocomplete=organization]").fill("Acme");
  await page.locator("input[type=email]").fill("bob@acme.com");
  await page.getByRole("button", { name: "Choose a person" }).click();
  await page.getByRole("button", { name: "Sam Host" }).click();
  await page.getByRole("button", { name: /Take a photo of your ID/ }).click();
  await expect(page.getByText("Licence barcode read")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Take photo of ID" }).click();
  await expect(page.getByText("Your ID says JANE MARIE SMITH")).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Take photo" }).click();
  await page.getByRole("button", { name: "Finish signing in" }).click();
  await expect(page.getByText("Thanks, Bob. You're signed in.")).toBeVisible({ timeout: 20_000 });
  const sent = called(calls, "kiosk_sign_in")[0]!.body;
  expect(sent).toMatchObject({ p_id_check: "mismatch", p_id_name: "JANE MARIE SMITH" });
  expect(JSON.stringify(sent)).not.toContain("S1234"); // the licence number is never sent
});
