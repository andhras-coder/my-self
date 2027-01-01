import { build } from "esbuild";
import { copyFile } from "node:fs/promises";
for (const app of ["owner", "restricted"]) {
  const entry = app === "owner" ? "auth/login" : "access/visitor";
  await build({
    entryPoints: ["apps/" + app + "/src/" + entry + ".tsx"],
    bundle: true,
    minify: true,
    outdir: "apps/" + app + "/dist",
    loader: { ".woff2": "file", ".png": "file" },
  });
  await copyFile(
    "apps/" + app + "/index.html",
    "apps/" + app + "/dist/index.html",
  );
}
