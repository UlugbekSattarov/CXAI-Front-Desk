// Puts the text reader's files in public/ocr so the tablet loads them from our
// own site instead of a third party. Runs before every build and dev start.
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const root = (pkg) => dirname(require.resolve(`${pkg}/package.json`));
const out = join(import.meta.dirname, "..", "public", "ocr");
mkdirSync(out, { recursive: true });

copyFileSync(join(root("tesseract.js"), "dist/worker.min.js"), join(out, "worker.min.js"));
for (const kind of ["", "-simd", "-relaxedsimd"]) {
  const f = `tesseract-core${kind}-lstm.wasm.js`;
  copyFileSync(join(root("tesseract.js-core"), f), join(out, f));
}
copyFileSync(join(root("@tesseract.js-data/eng"), "4.0.0_best_int/eng.traineddata.gz"), join(out, "eng.traineddata.gz"));
