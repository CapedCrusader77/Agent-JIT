import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const temp = await mkdtemp(join(tmpdir(), "agentjit-evaluate-"));
try {
  const outfile = join(temp, "evaluate.mjs");
  await build({ entryPoints: ["benchmarks/evaluate.ts"], outfile, bundle: true, platform: "node", format: "esm", target: "node22" });
  const { evaluate } = await import(pathToFileURL(outfile).href);
  const result = await evaluate(process.argv[2], process.argv[3]);
  console.log(JSON.stringify(result, null, 2));
} finally {
  await rm(temp, { recursive: true, force: true });
}
