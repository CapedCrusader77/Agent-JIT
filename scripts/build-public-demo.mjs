import { build } from "esbuild";
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const output = resolve("dist/public-demo");
const fixtures = resolve("node_modules/.cache/agentjit-public-fixtures.mjs");
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await mkdir(resolve("node_modules/.cache"), { recursive: true });
await build({ entryPoints: ["benchmarks/live-dataset.ts"], outfile: fixtures, bundle: true,
  platform: "node", format: "esm", packages: "external" });
const { training } = await import(pathToFileURL(fixtures).href);
await writeFile(resolve(output, "training.json"), JSON.stringify(Object.fromEntries(
  ["guesthouse", "tours", "pizza"].map(family => [family, training(family)]))));
await build({ entryPoints: ["public-demo/main.ts"], outfile: resolve(output, "main.js"),
  bundle: true, format: "esm", target: "es2022", minify: true });
await Promise.all(["index.html", "style.css"].map(file => cp(resolve("public-demo", file), resolve(output, file))));
