// Vercel runs this when a project builds from the repository. Each of the three
// projects sets AGENTJIT_SITE and the three origins, and receives that one site
// in Vercel's Build Output API layout.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { names, readOrigins, starterCommit, vercelRoutes } from "./hosting.mjs";

const site = process.env.AGENTJIT_SITE;
if (!names.includes(site)) {
  throw new Error("Set AGENTJIT_SITE to guesthouse, tours or pizza in this Vercel project's environment variables. " +
    "See docs/DEPLOYMENT.md.");
}
const origins = readOrigins();
// The origins are compiled into the files, so a wrong one breaks partner calls.
const domain = process.env.VERCEL_PROJECT_PRODUCTION_URL;
if (process.env.VERCEL_ENV === "production" && domain && new URL(origins[site]).host !== domain) {
  throw new Error("AGENTJIT_" + site.toUpperCase() + "_ORIGIN is " + origins[site] +
    ", but this project's domain is https://" + domain);
}

function run(command, args) {
  if (spawnSync(command, args, { stdio: "inherit" }).status !== 0) throw new Error(command + " " + args.join(" ") + " failed");
}
const starter = ".upstream/agentic-web";
if (!existsSync(starter)) {
  run("git", ["clone", "--quiet", "--filter=blob:none", "https://github.com/cognizant-ai-labs/agentic-web.git", starter]);
}
run("git", ["-C", starter, "checkout", "--quiet", "--detach", starterCommit]);
run(process.execPath, ["scripts/prepare-deployment.mjs"]);

const release = "dist/deployment/" + site;
const output = ".vercel/output";
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await cp(release, output + "/static", { recursive: true, filter: path => !path.endsWith("vercel.json") });
const config = JSON.parse(await readFile(release + "/vercel.json", "utf8"));
await writeFile(output + "/config.json", JSON.stringify({ version: 3, routes: vercelRoutes(config) }, null, 2) + "\n");
console.log("Built the " + site + " site for " + origins[site]);
