import { defineConfig } from "@playwright/test";

const port = 4173;
export const cameraArgs = (file: string) => ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-video-capture=${file}`];
export const ID_FRONT = "test-results/id-front.mjpeg";
export const ID_BACK = "test-results/id-back.mjpeg";

export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/fake-camera.ts",
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  outputDir: "test-results/runs",
  use: {
    baseURL: `http://localhost:${port}`,
    viewport: { width: 1280, height: 800 },
    screenshot: "only-on-failure",
    permissions: ["camera"],
    launchOptions: { args: cameraArgs(ID_FRONT) },
  },
  // Tests the real production build. The database is faked in e2e/backend.ts.
  webServer: { command: `npm run build && npx vite preview --port ${port} --strictPort`, port, timeout: 180_000, reuseExistingServer: !process.env.CI },
});
