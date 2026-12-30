import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
const temp = await mkdtemp(join(tmpdir(), "agentjit-compare-"));
try {
  const outfile = join(temp, "compare.mjs");
  await build({ entryPoints: ["benchmarks/compare.ts"], outfile, bundle: true, platform: "node", format: "esm", target: "node22" });
  const { compare } = await import(pathToFileURL(outfile).href);
  console.log(JSON.stringify(await compare(), null, 2));
} finally { await rm(temp, { recursive: true, force: true }); }
