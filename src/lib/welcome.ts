import type { Site } from "./types";

export interface Welcome {
  headline: string;
  subhead: string;
  message: string;
  signIn: string;
  signOut: string;
  background: "plain" | "colour" | "image";
  colour: string;
  imagePath: string;
}

export const WELCOME_DEFAULTS: Welcome = {
  headline: "Welcome to CXAI.",
  subhead: "Please sign in here.",
  message: "",
  signIn: "Sign in",
  signOut: "Sign out",
  background: "plain",
  colour: "#0b2a3a",
  imagePath: "",
};

/** Fills gaps with the defaults. Button labels can't be empty and the colour must be a real one. */
export function welcomeOf(site: Pick<Site, "welcome"> | null | undefined): Welcome {
  const w = { ...WELCOME_DEFAULTS, ...(site?.welcome ?? {}) };
  if (!w.signIn.trim()) w.signIn = WELCOME_DEFAULTS.signIn;
  if (!w.signOut.trim()) w.signOut = WELCOME_DEFAULTS.signOut;
  if (!/^#[0-9a-f]{6}$/i.test(w.colour)) w.colour = WELCOME_DEFAULTS.colour;
  if (!["plain", "colour", "image"].includes(w.background) || (w.background === "image" && !w.imagePath)) w.background = "plain";
  return w;
}

/** Whether white text is easier to read than dark text on this colour (WCAG contrast). */
export function needsLightText(hex: string): boolean {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! < 0.179;
}
