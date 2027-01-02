import { chunks } from "./chunking";
import { env, pipeline } from "/transformers.mjs";
const { assets, revision, spec, dimensions, model: modelId } = __MODEL_SPEC__;
const cacheName = "myself-" + modelId + "-" + revision;
let model;
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = "/models/";
env.useBrowserCache = false;
env.useCustomCache = true;
env.backends.onnx.wasm.numThreads = 1;
env.backends.onnx.wasm.wasmPaths = location.origin + "/";
async function prepare() {
  if (model) return spec;
  const cache = await caches.open(cacheName);
  const verified = new Map();
  for (const [file, expected] of Object.entries(assets)) {
    const url = env.localModelPath + modelId + "/" + file;
    const cached = await cache.match(url);
    const response =
      cached || (await fetch(url, { redirect: "error", cache: "no-store" }));
    if (!response.ok)
      throw Error("Missing model. Run npm run prepare:model and retry.");
    const bytes = await response.arrayBuffer();
    const hex = Array.from(
      new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
      (b) => b.toString(16).padStart(2, "0"),
    ).join("");
    if (hex !== expected) {
      await cache.delete(url);
      throw Error("Invalid model file. Run npm run prepare:model.");
    }
    if (!cached) await cache.put(url, new Response(bytes));
    verified.set(url, bytes);
    postMessage({ progress: "Verified " + file });
  }
  env.customCache = {
    match: async (url) => {
      const bytes = verified.get(url);
      return bytes ? new Response(bytes) : undefined;
    },
    put: async () => {},
  };
  postMessage({ progress: "Loading local model…" });
  model = await pipeline("feature-extraction", modelId, {
    dtype: "q8",
    device: "wasm",
    local_files_only: true,
  });
  verified.clear();
  return spec;
}
async function embed(text) {
  const result = await model(text, { pooling: "mean", normalize: true });
  if (result.data.length !== dimensions || !result.data.every(Number.isFinite))
    throw Error("Invalid embedding");
  return result.data;
}
function encode(v) {
  const buf = new DataView(
    new ArrayBuffer(dimensions * Float32Array.BYTES_PER_ELEMENT),
  );
  v.forEach((n, i) => buf.setFloat32(i * 4, n, true));
  return btoa(String.fromCharCode(...new Uint8Array(buf.buffer)));
}
onmessage = async ({ data }) => {
  try {
    if (data.action === "clear") {
      await model?.dispose();
      model = null;
      await caches.delete(cacheName);
      postMessage({ result: true });
      return;
    }
    await prepare();
    if (data.action === "query") {
      if (model.tokenizer.encode(data.text).length > 500)
        throw Error("Shorten your question.");
      postMessage({ result: await embed("query: " + data.text) });
      return;
    }
    if (data.action === "prepare") {
      postMessage({ result: spec });
      return;
    }
    const parts = chunks(
      data.text,
      (t) => model.tokenizer.encode(t, { add_special_tokens: false }).length,
    );
    if (data.action === "index") {
      const cached = new Map();
      const passage = (p) => p.prefix + data.text.slice(p.start, p.end);
      for (const p of data.reuse || []) cached.set(passage(p), p.vector);
      let reused = 0;
      for (const [i, p] of parts.entries()) {
        const text = passage(p);
        const vector = cached.get(text);
        postMessage({
          progress:
            (vector ? "Reusing" : "Generating") +
            " embedding " +
            (i + 1) +
            " of " +
            parts.length,
        });
        if (vector) reused++;
        p.vector = vector || encode(await embed("passage: " + text));
        cached.set(text, p.vector);
      }
      postMessage({ result: { parts, reused } });
      return;
    }
    postMessage({ result: parts });
  } catch (e) {
    console.error(e.name, e.message?.slice(0, 120));
    postMessage({
      error: /^(Chunk quality|Missing model|Invalid model|Shorten your)/.test(
        e.message,
      )
        ? e.message
        : "Local embedding unavailable. Check model files and device memory.",
    });
  }
};
