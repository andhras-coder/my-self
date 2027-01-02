import { readFileSync, existsSync } from "node:fs";
import { parseEnv } from "node:util";
const path = new URL("../.env", import.meta.url);
const config = existsSync(path) ? parseEnv(readFileSync(path, "utf8")) : {};
export const model = process.env.EMBEDDING_MODEL ?? config.EMBEDDING_MODEL;
export const dimensions = Number(
  process.env.EMBEDDING_DIMENSIONS ?? config.EMBEDDING_DIMENSIONS,
);
if (
  model?.split("/").some((s) => /^\.+$/.test(s)) ||
  !/^[\w-]+\/[\w.-]+$/.test(model || "") ||
  !Number.isSafeInteger(dimensions) ||
  dimensions < 1 ||
  dimensions > 4096
)
  throw Error("Configure EMBEDDING_MODEL and EMBEDDING_DIMENSIONS in .env");
export const assetRoot = "models/" + model + "/";
export const revision = "761b726dd34fb83930e26aab4e9ac3899aa1fa78";
export const spec =
  model + "@" + revision + ":q8:mean:normalized:f32le:" + dimensions + ":v2";
export const assets = {
  "config.json":
    "cb99455288675345e1a4f411438d5d0adbba5fbd3a67ea4fb03c015433b996c1",
  "tokenizer_config.json":
    "a1d6bc8734a6f635dc158508bef000f8e2e5a759c7d92f984b2c86e5ff53425b",
  "tokenizer.json":
    "0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39",
  "onnx/model_quantized.onnx":
    "f80102d3f2a1229f387d3c81909990d8945513e347b0eab049f7de3c6f98c193",
};
