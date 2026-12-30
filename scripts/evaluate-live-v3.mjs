import { build } from "esbuild";
import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

// Local origins are isolated from the normal demo. Credentials stay in this
// process and are removed from the browser and local server environments.
process.env.AGENTJIT_GUESTHOUSE_ORIGIN ??= "http://127.0.0.1:18080";
process.env.AGENTJIT_TOURS_ORIGIN ??= "http://localhost:18081";
const dir = resolve("node_modules/.cache/agentjit-eval");
await mkdir(dir, { recursive:true });
const outfile = join(dir, "runner-"+process.pid+".mjs");
const controller = new AbortController();
const stop = () => controller.abort();
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
try {
  await build({ entryPoints:["benchmarks/live-runner.ts"], outfile, bundle:true, platform:"node",
    format:"esm", target:"node22", packages:"external" });
  const { evaluateLive } = await import(pathToFileURL(outfile).href);
  console.log(JSON.stringify(await evaluateLive(process.argv.slice(2), controller.signal),null,2));
} catch {
  console.error("Evaluation stopped. Check configuration, request budget, local browser and partial report.");
  process.exitCode = 1;
} finally {
  process.removeListener("SIGINT", stop); process.removeListener("SIGTERM", stop);
  await rm(outfile, { force:true });
}
