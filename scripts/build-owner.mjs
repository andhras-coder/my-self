import { build } from "esbuild";
import { copyFile } from "node:fs/promises";
import {
  assets,
  revision,
  spec,
  model,
  dimensions,
  assetRoot,
} from "./model-spec.mjs";
import { readFile } from "node:fs/promises";
const local = new URL(
  "../apps/owner/dist/" + assetRoot + "config.json",
  import.meta.url,
);
const installed = await readFile(local, "utf8").catch((e) => {
  if (e.code !== "ENOENT") throw e;
});
if (installed && JSON.parse(installed).hidden_size !== dimensions)
  throw Error("EMBEDDING_DIMENSIONS conflicts with the installed model");
const localAssets = {
  "transformers.mjs": "@huggingface/transformers/dist/transformers.min.js",
  "ort-wasm-simd-threaded.jsep.mjs":
    "@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.mjs",
  "ort-wasm-simd-threaded.jsep.wasm":
    "@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.wasm",
  "pdf.mjs": "pdfjs-dist/build/pdf.mjs",
  "pdf-worker.mjs": "pdfjs-dist/build/pdf.worker.mjs",
  "ocr.js": "tesseract.js/dist/worker.min.js",
  "ocr-core.js": "tesseract.js-core/tesseract-core-lstm.wasm.js",
  "eng.traineddata.gz":
    "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
  "tel.traineddata.gz":
    "@tesseract.js-data/tel/4.0.0_best_int/tel.traineddata.gz",
};
await build({
  entryPoints: ["apps/owner/src/retrieval/rag-worker.js"],
  define: {
    __MODEL_SPEC__: JSON.stringify({
      assets,
      revision,
      spec,
      dimensions,
      model,
    }),
  },
  format: "esm",
  bundle: true,
  external: ["/transformers.mjs"],
  outfile: "apps/owner/dist/rag-worker.js",
});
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
    define:
      app === "owner"
        ? { __EMBEDDING__: JSON.stringify({ model, dimensions }) }
        : {},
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
