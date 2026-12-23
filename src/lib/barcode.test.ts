// Makes a real licence barcode, then reads it back the way the tablet does.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { prepareZXingModule, readBarcodes, writeBarcode } from "zxing-wasm/full";
import { LICENCE_READER } from "./idReader";
import { licenceName } from "./names";

const wasm = readFileSync(createRequire(import.meta.url).resolve("zxing-wasm/full/zxing_full.wasm"));
prepareZXingModule({ overrides: { wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.length) as ArrayBuffer } });

it("reads the name from a PDF417 licence barcode", async () => {
  const text = "@\n\x1e\rANSI 636012080002DL00410234ON02750010DLDCSSMITH\nDDEN\nDACJANE\nDDFN\nDADMARIE\nDDGN\nDCAG\nDBB19900102\nDAQS1234-56789-00102\n\r";
  const { image, error } = await writeBarcode(text, { format: "PDF417", scale: 3 });
  expect(error).toBe("");
  const [found] = await readBarcodes(image!, LICENCE_READER);
  expect(licenceName(found!.text)).toBe("JANE MARIE SMITH");
});
