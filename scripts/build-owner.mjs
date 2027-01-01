import { build } from "esbuild";
import { copyFile } from "node:fs/promises";
const localAssets = {
  "pdf.mjs": "pdfjs-dist/build/pdf.mjs",
  "pdf-worker.mjs": "pdfjs-dist/build/pdf.worker.mjs",
  "ocr.js": "tesseract.js/dist/worker.min.js",
  "ocr-core.js": "tesseract.js-core/tesseract-core-lstm.wasm.js",
  "eng.traineddata.gz":
    "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
  "tel.traineddata.gz":
    "@tesseract.js-data/tel/4.0.0_best_int/tel.traineddata.gz",
};
for (const app of ["owner", "restricted", "public"]) {
  const entry =
    app === "owner"
      ? "auth/login"
      : app === "public"
        ? "status"
        : "access/visitor";
  await build({
    entryPoints: ["apps/" + app + "/src/" + entry + ".tsx"],
    bundle: true,
    // Shared components live outside the individual app tsconfigs.
    jsx: "automatic",
    minify: true,
    outdir: "apps/" + app + "/dist",
    loader: { ".woff2": "file", ".png": "file" },
  });
  await copyFile(
    "apps/" + app + "/index.html",
    "apps/" + app + "/dist/index.html",
  );
  if (app === "owner")
    for (const [target, source] of Object.entries(localAssets))
      await copyFile("node_modules/" + source, "apps/owner/dist/" + target);
}
