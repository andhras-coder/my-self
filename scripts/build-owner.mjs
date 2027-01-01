import { build } from "esbuild";
import { copyFile } from "node:fs/promises";
await build({
  entryPoints: ["apps/owner/src/auth/login.tsx"],
  bundle: true,
  minify: true,
  outdir: "apps/owner/dist",
  loader: { ".woff2": "file", ".png": "file" },
});
await copyFile("apps/owner/index.html", "apps/owner/dist/index.html");
