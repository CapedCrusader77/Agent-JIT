import { build } from "esbuild";
import { copyFile } from "node:fs/promises";
const config = { bundle: true, format: "esm", target: "es2022", minify: true };
await Promise.all([
  build({ ...config, entryPoints: ["examples/guesthouse.ts"], outfile: "dist/agentjit.js" }),
  build({
    ...config,
    entryPoints: ["dashboard/main.tsx"],
    outdir: "dist/dashboard",
    loader: { ".woff2": "file" },
    splitting: true,
    chunkNames: "chunk-[hash]",
  }),
]);
await copyFile("dashboard/index.html", "dist/dashboard/index.html");
