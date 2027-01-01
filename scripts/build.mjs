import { build } from "esbuild";
import { copyFile } from "node:fs/promises";
const define = {
  __AGENTJIT_GUESTHOUSE_ORIGIN__: JSON.stringify(process.env.AGENTJIT_GUESTHOUSE_ORIGIN ?? "http://127.0.0.1:8080"),
  __AGENTJIT_TOURS_ORIGIN__: JSON.stringify(process.env.AGENTJIT_TOURS_ORIGIN ?? "http://localhost:8081"),
  __AGENTJIT_PIZZA_ORIGIN__: JSON.stringify(process.env.AGENTJIT_PIZZA_ORIGIN ?? "http://localhost:8083"),
};
const dest = process.argv.includes("--deployment") ? "dist/deployment/build" : "dist";
const config = { bundle: true, format: "esm", target: "es2022", minify: true, define };
await Promise.all([
  build({ ...config, entryPoints: ["examples/guesthouse.ts"], outfile: dest + "/agentjit.js" }),
  build({ ...config, entryPoints: ["examples/tours.ts"], outfile: dest + "/agentjit-tours.js" }),
  build({ ...config, entryPoints: ["examples/pizza.ts"], outfile: dest + "/agentjit-pizza.js" }),
  build({ ...config, entryPoints: ["examples/governance-api.ts"], outfile: dest + "/agentjit-governance.js" }),
  build({ ...config, entryPoints: ["examples/schema-api.ts"], outfile: dest + "/agentjit-schema.js" }),
  dest === "dist" && build({ ...config, entryPoints: ["examples/evaluation-api.ts"], outfile: dest + "/agentjit-eval.js" }),
  build({
    ...config,
    entryPoints: ["dashboard/main.tsx"],
    outdir: dest + "/dashboard",
    loader: { ".woff2": "file" },
    splitting: true,
    chunkNames: "chunk-[hash]",
  }),
]);
await copyFile("dashboard/index.html", dest + "/dashboard/index.html");
