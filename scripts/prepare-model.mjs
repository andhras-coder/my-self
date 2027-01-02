// Provision verified public assets only.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import {
  assets,
  revision,
  model,
  dimensions,
  assetRoot,
} from "./model-spec.mjs";
const base = new URL("../apps/owner/dist/" + assetRoot, import.meta.url);
await mkdir(new URL("onnx/", base), { recursive: true });
const hash = (b) => createHash("sha256").update(b).digest("hex");
for (const [path, expected] of Object.entries(assets)) {
  const file = new URL(path, base);
  if (
    await readFile(file).then(
      (b) => hash(b) === expected,
      () => false,
    )
  )
    continue;
  console.log("Preparing", path);
  const response = await fetch(
    "https://huggingface.co/" + model + "/resolve/" + revision + "/" + path,
  );
  if (!response.ok) throw Error("Model unavailable: " + response.status);
  const data = Buffer.from(await response.arrayBuffer());
  if (hash(data) !== expected) throw Error("Integrity check failed: " + path);
  await writeFile(file, data);
}
if (
  JSON.parse(await readFile(new URL("config.json", base), "utf8"))
    .hidden_size !== dimensions
)
  throw Error("EMBEDDING_DIMENSIONS conflicts with model config");
console.log("Verified", model, dimensions, "dimensions");
