// Visitor badge, drawn as a picture sized for a Brother 62 mm label
// (62 x 100 mm at 300 dpi). "colour" is for screens; "redblack" suits
// Brother's black/red rolls (DK-22251) and "mono" black-only rolls.
import QRCode from "qrcode";

export interface BadgeInfo {
  visitId: string;
  fullName: string;
  company?: string;
  hostName?: string;
  siteName?: string;
  signedInAt: Date;
  photoUrl?: string | null;
  palette?: Palette;
}

export type Palette = "colour" | "mono" | "redblack";

const COLOUR = { navy: "#0b2a3a", accent: "#2f6fe8", text: "#14171c", muted: "#4f5866", tagText: "#fff" };
const MONO = { navy: "#000", accent: "#000", text: "#000", muted: "#000", tagText: "#fff" };
const REDBLACK = { navy: "#000", accent: "#e00000", text: "#000", muted: "#000", tagText: "#fff" };

export const BADGE_MM = { width: 100, height: 62 };
const DPI = 300;
const W = Math.round((BADGE_MM.width / 25.4) * DPI); // 1181
const H = Math.round((BADGE_MM.height / 25.4) * DPI); // 732
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    if (!src.startsWith("blob:") && !src.startsWith("data:")) img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

// Shrink the font until the text fits the width, with a floor.
function fit(ctx: CanvasRenderingContext2D, text: string, weight: number, size: number, min: number, maxW: number) {
  let s = size;
  do {
    ctx.font = `${weight} ${s}px ${FONT}`;
    if (ctx.measureText(text).width <= maxW) return s;
    s -= 2;
  } while (s > min);
  return s;
}

function ellipsis(ctx: CanvasRenderingContext2D, text: string, maxW: number) {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + "…").width > maxW) t = t.slice(0, -1);
  return t + "…";
}

// Draw a photo cropped to a square, in grey (thermal printers are one colour).
function drawPhoto(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, size: number, mono: boolean) {
  const s = Math.min(img.naturalWidth, img.naturalHeight);
  const sx = (img.naturalWidth - s) / 2;
  const sy = (img.naturalHeight - s) / 2;
  ctx.save();
  if (mono) ctx.filter = "grayscale(1) contrast(1.15) brightness(1.05)";
  ctx.beginPath();
  ctx.roundRect(x, y, size, size, 24);
  ctx.clip();
  ctx.drawImage(img, sx, sy, s, s, x, y, size, size);
  ctx.restore();
}

export async function drawBadge(info: BadgeInfo): Promise<HTMLCanvasElement> {
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d")!;
  const palette = info.palette ?? "colour";
  const mono = palette !== "colour"; // greyscale photo and logo for label printers
  const col = palette === "redblack" ? REDBLACK : palette === "mono" ? MONO : COLOUR;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = col.text;
  ctx.textBaseline = "alphabetic";

  const pad = 40;

  // Top: logo left, VISITOR tag right.
  const logo = await loadImage("/logo.png");
  const topH = 96;
  if (logo) {
    const h = 76;
    const w = (logo.naturalWidth / logo.naturalHeight) * h;
    ctx.save();
    if (mono) ctx.filter = "grayscale(1) contrast(1.3)";
    ctx.drawImage(logo, pad, pad - 6, w, h);
    ctx.restore();
  }
  ctx.font = `800 52px ${FONT}`;
  const tag = "VISITOR";
  const tagW = ctx.measureText(tag).width + 48;
  ctx.fillStyle = col.accent;
  ctx.beginPath();
  ctx.roundRect(W - pad - tagW, pad - 8, tagW, 80, 14);
  ctx.fill();
  ctx.fillStyle = col.tagText;
  ctx.fillText(tag, W - pad - tagW + 24, pad + 52);

  // Divider.
  const lineY = pad + topH;
  if (palette === "mono") {
    ctx.fillStyle = col.navy;
    ctx.fillRect(pad, lineY, W - pad * 2, 4);
  } else if (palette === "redblack") {
    ctx.fillStyle = col.accent;
    ctx.fillRect(pad, lineY, W - pad * 2, 8);
  } else {
    const g = ctx.createLinearGradient(pad, 0, W - pad, 0);
    g.addColorStop(0, COLOUR.navy);
    g.addColorStop(1, COLOUR.accent);
    ctx.fillStyle = g;
    ctx.fillRect(pad, lineY, W - pad * 2, 8);
    // Colour strip along the bottom edge.
    ctx.fillRect(0, H - 14, W, 14);
  }

  // Photo (left) and QR (bottom right).
  const bodyTop = lineY + 30;
  const photoSize = Math.min(H - bodyTop - pad, 400);
  let textX = pad;
  if (info.photoUrl) {
    const photo = await loadImage(info.photoUrl);
    if (photo) {
      drawPhoto(ctx, photo, pad, bodyTop, photoSize, mono);
      ctx.lineWidth = mono ? 4 : 6;
      ctx.strokeStyle = col.accent;
      ctx.beginPath();
      ctx.roundRect(pad, bodyTop, photoSize, photoSize, 24);
      ctx.stroke();
      textX = pad + photoSize + 36;
    }
  }
  const qrSize = 180;
  const qr = document.createElement("canvas");
  await QRCode.toCanvas(qr, `cxai-visit:${info.visitId}`, {
    width: qrSize,
    margin: 0,
    errorCorrectionLevel: "M",
    color: { dark: col.navy, light: "#ffffff" },
  });
  ctx.drawImage(qr, W - pad - qrSize, H - pad - qrSize, qrSize, qrSize);

  // Text block.
  const textW = W - pad - textX;
  let y = bodyTop + 10;

  const name = info.fullName.trim() || "Visitor";
  const nameSize = fit(ctx, name, 800, 92, 50, textW);
  ctx.font = `800 ${nameSize}px ${FONT}`;
  ctx.fillStyle = col.navy;
  // Long names wrap to two lines at the smallest size.
  const words = name.split(/\s+/);
  if (ctx.measureText(name).width > textW && words.length > 1) {
    const first = words.slice(0, Math.ceil(words.length / 2)).join(" ");
    const rest = words.slice(Math.ceil(words.length / 2)).join(" ");
    y += nameSize;
    ctx.fillText(ellipsis(ctx, first, textW), textX, y);
    y += nameSize + 4;
    ctx.fillText(ellipsis(ctx, rest, textW), textX, y);
  } else {
    y += nameSize;
    ctx.fillText(ellipsis(ctx, name, textW), textX, y);
  }

  if (info.company?.trim()) {
    ctx.font = `500 ${fit(ctx, info.company.trim(), 500, 52, 36, textW)}px ${FONT}`;
    ctx.fillStyle = col.muted;
    y += 66;
    ctx.fillText(ellipsis(ctx, info.company.trim(), textW), textX, y);
  }

  // Lower lines sit left of the QR code: who they're visiting, then the date.
  const lowW = W - pad - qrSize - 24 - textX;
  const d = info.signedInAt;
  const when = `${d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })} · ${d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
  let ly = H - pad - 6;
  ctx.font = `500 ${fit(ctx, when, 500, 38, 28, lowW)}px ${FONT}`;
  ctx.fillStyle = col.muted;
  ctx.fillText(ellipsis(ctx, when, lowW), textX, ly);
  if (info.hostName) {
    ly -= 62;
    ctx.font = `700 ${fit(ctx, info.hostName, 700, 46, 30, lowW)}px ${FONT}`;
    ctx.fillStyle = col.navy;
    ctx.fillText(ellipsis(ctx, info.hostName, lowW), textX, ly);
    ly -= 52;
    ctx.font = `600 30px ${FONT}`;
    ctx.fillStyle = col.accent;
    ctx.fillText("VISITING", textX, ly);
  }

  return c;
}

export async function badgePng(info: BadgeInfo): Promise<string> {
  return (await drawBadge(info)).toDataURL("image/png");
}

// Native printing: the Android app's BadgePrinter plugin talks to the Brother
// printer over Wi-Fi. In a normal browser none of this is available.
export interface PrinterSettings { host: string; twoColour: boolean }
export interface FoundPrinter { name: string; host: string }
interface BadgePrinterPlugin {
  print(options: { image: string }): Promise<void>;
  isReady(): Promise<PrinterSettings & { ready: boolean }>;
  getSettings(): Promise<PrinterSettings>;
  setSettings(options: PrinterSettings): Promise<PrinterSettings>;
  discover(): Promise<{ printers: FoundPrinter[] }>;
}
interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  registerPlugin?: <T>(name: string) => T;
  Plugins?: Record<string, unknown>;
}
let plugin: BadgePrinterPlugin | null | undefined;
export function badgePrinter(): BadgePrinterPlugin | null {
  if (plugin !== undefined) return plugin;
  const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  if (!cap?.isNativePlatform?.()) return (plugin = null);
  plugin = (cap.registerPlugin?.<BadgePrinterPlugin>("BadgePrinter") ?? (cap.Plugins?.BadgePrinter as BadgePrinterPlugin)) || null;
  return plugin;
}

export function isNativeApp() {
  return Boolean((window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor?.isNativePlatform?.());
}

// Draws the label version for the connected printer and prints it.
// Returns false when no printer is set up.
export async function printBadge(info: BadgeInfo): Promise<boolean> {
  const p = badgePrinter();
  if (!p) return false;
  let ready: PrinterSettings & { ready: boolean };
  try {
    ready = await p.isReady();
  } catch {
    return false;
  }
  if (!ready.ready) return false;
  const png = await badgePng({ ...info, palette: ready.twoColour ? "redblack" : "mono" });
  await p.print({ image: png });
  return true;
}

// Browser fallback: print the badge picture at label size from a hidden frame.
export function printBadgeInBrowser(png: string) {
  const f = document.createElement("iframe");
  f.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  document.body.appendChild(f);
  const d = f.contentDocument!;
  d.open();
  d.write(`<!doctype html><html><head><title>Visitor badge</title><style>
    @page { size: ${BADGE_MM.width}mm ${BADGE_MM.height}mm; margin: 0 }
    html, body { margin: 0 }
    img { width: ${BADGE_MM.width}mm; height: ${BADGE_MM.height}mm; display: block }
  </style></head><body><img src="${png}"></body></html>`);
  d.close();
  const img = d.querySelector("img")!;
  const go = () => {
    f.contentWindow!.focus();
    f.contentWindow!.print();
    setTimeout(() => f.remove(), 60_000);
  };
  if (img.complete) go();
  else img.onload = go;
}
