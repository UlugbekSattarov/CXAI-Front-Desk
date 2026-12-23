import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { chromium } from "@playwright/test";
import { prepareZXingModule, writeBarcode } from "zxing-wasm/full";
import { ID_BACK, ID_FRONT } from "../playwright.config";

const LICENCE = "@\n\x1e\rANSI 636012080002DL00410234ON02750010DLDCSSMITH\nDDEN\nDACJANE\nDDFN\nDADMARIE\nDDGN\nDCAG\nDBB19900102\nDAQS1234-56789-00102\n\r";

/** Films for the browser's fake camera: the front and back of a made-up ID for Jane Smith. */
export default async function setup() {
  const wasm = readFileSync(createRequire(import.meta.url).resolve("zxing-wasm/full/zxing_full.wasm"));
  prepareZXingModule({ overrides: { wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.length) as ArrayBuffer } });
  const { svg } = await writeBarcode(LICENCE, { format: "PDF417" });

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  mkdirSync("test-results", { recursive: true });
  const film = async (file: string, card: string) => {
    await page.setContent(`<style>svg { width: 100%; height: auto }</style>
      <body style="margin:0;background:#444;font-family:Arial;display:grid;place-items:center;height:100vh">
      <div style="background:#eef3f8;border-radius:30px;width:1000px;height:600px;padding:40px;box-sizing:border-box;color:#111">${card}</div></body>`);
    const frame = await page.screenshot({ type: "jpeg", quality: 90 });
    writeFileSync(file, Buffer.concat([frame, frame]));
  };
  await film(ID_FRONT, `<h1 style="font-size:50px;margin:0">SAMPLE IDENTITY CARD</h1>
    <p style="font-size:26px;margin:50px 0 0">NAME</p><p style="font-size:56px;margin:0">SMITH<br>JANE MARIE</p>
    <p style="font-size:26px;margin:30px 0 0">CITY</p><p style="font-size:40px;margin:0">MISSISSAUGA</p>`);
  await film(ID_BACK, svg);
  await browser.close();
}
