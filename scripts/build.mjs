import { build } from "esbuild";
import { copyFile } from "node:fs/promises";
const define = {
  __AGENTJIT_GUESTHOUSE_ORIGIN__: JSON.stringify(process.env.AGENTJIT_GUESTHOUSE_ORIGIN ?? "http://127.0.0.1:8080"),
  __AGENTJIT_TOURS_ORIGIN__: JSON.stringify(process.env.AGENTJIT_TOURS_ORIGIN ?? "http://localhost:8081"),
  __AGENTJIT_PIZZA_ORIGIN__: JSON.stringify(process.env.AGENTJIT_PIZZA_ORIGIN ?? "http://localhost:8083"),
};
const config = { bundle: true, format: "esm", target: "es2022", minify: true, define };
await Promise.all([
  build({ ...config, entryPoints: ["examples/guesthouse.ts"], outfile: "dist/agentjit.js" }),
  build({ ...config, entryPoints: ["examples/tours.ts"], outfile: "dist/agentjit-tours.js" }),
  build({ ...config, entryPoints: ["examples/pizza.ts"], outfile: "dist/agentjit-pizza.js" }),
  build({ ...config, entryPoints: ["examples/schema-api.ts"], outfile: "dist/agentjit-schema.js" }),
  build({ ...config, entryPoints: ["examples/evaluation-api.ts"], outfile: "dist/agentjit-eval.js" }),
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
