import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
const temp = await mkdtemp(join(tmpdir(), "agentjit-live-"));
try {
  const outfile = join(temp, "live.mjs");
  await build({ entryPoints: ["benchmarks/live.ts"], outfile, bundle: true, platform: "node", format: "esm", target: "node22" });
  const { live } = await import(pathToFileURL(outfile).href);
  console.log(JSON.stringify(await live(process.argv.slice(2)), null, 2));
} catch {
  console.error("Live evaluation stopped. Check provider URL, limit, credentials, rates and budget configuration.");
  process.exitCode = 1;
} finally { await rm(temp, { recursive: true, force: true }); }
