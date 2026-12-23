// Reads a photo ID on the tablet itself. Nothing is sent to an outside service.
// Both readers are loaded only when a visitor opens the ID camera.
import type { ReaderOptions } from "zxing-wasm/reader";
import { licenceName, nameParts, type IdReading } from "./names";

/** Plain text keeps the line breaks that separate the fields. */
export const LICENCE_READER: ReaderOptions = { formats: ["PDF417"], textMode: "Plain", tryHarder: true, maxNumberOfSymbols: 1 };

let barcodeReader: Promise<typeof import("zxing-wasm/reader")> | null = null;

/** The name from a driver's licence barcode in this picture, or null. */
export async function readLicenceBarcode(image: Blob | ImageData): Promise<string | null> {
  barcodeReader ??= Promise.all([import("zxing-wasm/reader"), import("zxing-wasm/reader/zxing_reader.wasm?url")]).then(([z, wasm]) => {
    z.prepareZXingModule({ overrides: { locateFile: (p: string, prefix: string) => (p.endsWith(".wasm") ? wasm.default : prefix + p) } });
    return z;
  });
  const z = await barcodeReader;
  const found = await z.readBarcodes(image, LICENCE_READER);
  return found[0]?.text ? licenceName(found[0].text) : null;
}

/** Every word visible in the picture. */
async function readWords(image: Blob): Promise<string[]> {
  const { createWorker } = await import("tesseract.js");
  const files = `${location.origin}/ocr`;
  const worker = await createWorker("eng", 1, { workerPath: `${files}/worker.min.js`, corePath: files, langPath: files, workerBlobURL: false });
  try {
    const { data } = await worker.recognize(image);
    return [...new Set(nameParts(data.text))].filter((w) => w.length > 1);
  } finally {
    await worker.terminate();
  }
}

/** Never throws: an ID that can't be read is simply left for reception to check. */
export async function readId(photo: Blob, scannedName: string | null): Promise<IdReading> {
  const barcodeName = scannedName ?? (await readLicenceBarcode(photo).catch(() => null));
  if (barcodeName) return { barcodeName, words: [] };
  return { barcodeName: null, words: await readWords(photo).catch(() => []) };
}

export function within<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))]);
}
