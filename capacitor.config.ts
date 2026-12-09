import type { CapacitorConfig } from "@capacitor/cli";

// The Android app loads the live reception screen, so it updates whenever the
// website does. Only native extras (printing, kiosk mode) live in android/.
const config: CapacitorConfig = {
  appId: "com.cxai.frontdesk",
  appName: "CXAI Front Desk",
  webDir: "dist",
  server: {
    url: "https://cxai-front-desk.ulugbek-sattarov.workers.dev/reception",
    androidScheme: "https",
  },
  android: { backgroundColor: "#14171c" },
};

export default config;
