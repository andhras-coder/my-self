import { env, pipeline } from "/transformers.mjs";
import { assets, revision, spec } from "../../../../scripts/model-spec.mjs";
const cacheName = "myself-e5-" + revision;
let model;
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = "/";
env.useBrowserCache = false;
env.useCustomCache = true;
env.backends.onnx.wasm.numThreads = 1;
env.backends.onnx.wasm.wasmPaths = location.origin + "/";
async function prepare() {
  if (model) return spec;
  const cache = await caches.open(cacheName);
  const verified = new Map();
  for (const [file, expected] of Object.entries(assets)) {
    const url = "/e5/" + file;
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
  model = await pipeline("feature-extraction", "e5", {
    dtype: "q8",
    device: "wasm",
    local_files_only: true,
  });
  verified.clear();
  return spec;
}
async function embed(text) {
  const result = await model(text, { pooling: "mean", normalize: true });
  if (result.data.length !== 384 || !result.data.every(Number.isFinite))
    throw Error("Invalid embedding");
  return result.data;
}
function encode(v) {
  const buf = new DataView(new ArrayBuffer(1536));
  v.forEach((n, i) => buf.setFloat32(i * 4, n, true));
  return btoa(String.fromCharCode(...new Uint8Array(buf.buffer)));
}
function chunks(text) {
  const count = (t) =>
    model.tokenizer.encode(t, { add_special_tokens: false }).length;
  const out = [];
  const points = [0];
  for (const ch of text) points.push(points.at(-1) + ch.length);
  let start = 0,
    previous = 0;
  while (start < points.length - 1) {
    let end = points.length - 1;
    const span = (a, b) => text.slice(points[a], points[b]);
    if (count(span(start, end)) > 450) {
      let low = start + 1,
        high = end;
      while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        if (count(span(start, mid)) <= 300) low = mid;
        else high = mid - 1;
      }
      end = low;
      const part = span(start, end);
      for (const boundary of ["\n\n", "\n", ". ", "। ", " "]) {
        const n = part.lastIndexOf(boundary);
        if (n >= part.length * 0.68) {
          end = start + Array.from(part.slice(0, n + boundary.length)).length;
          break;
        }
      }
    }
    const tokens = count(span(start, end));
    if (!tokens || tokens > 450 || end <= previous)
      throw Error("Unable to create a safe chunk");
    out.push({ start: points[start], end: points[end], tokens });
    if (end === points.length - 1) break;
    let a = start + 1,
      b = end;
    while (a < b) {
      const mid = Math.floor((a + b) / 2);
      if (count(span(mid, end)) > 50) a = mid + 1;
      else b = mid;
    }
    // Prefer a whole word over a partial word in the shared context.
    let word = a;
    while (word < end && !/\s/u.test(span(word - 1, word))) word++;
    if (word < end && count(span(word, end)) <= 50) a = word;
    previous = end;
    start = a;
  }
  return out;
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
    const parts = chunks(data.text);
    if (data.action === "index") {
      for (const [i, p] of parts.entries()) {
        postMessage({
          progress: "Generating embedding " + (i + 1) + " of " + parts.length,
        });
        p.vector = encode(
          await embed("passage: " + data.text.slice(p.start, p.end)),
        );
      }
    }
    postMessage({ result: parts });
  } catch (e) {
    console.error(e.name, e.message?.slice(0, 120));
    postMessage({
      error: /^(Missing model|Invalid model|Shorten your)/.test(e.message)
        ? e.message
        : "Local embedding unavailable. Check model files and device memory.",
    });
  }
};
