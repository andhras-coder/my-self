import { build } from "esbuild";
import { copyFile } from "node:fs/promises";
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
}
