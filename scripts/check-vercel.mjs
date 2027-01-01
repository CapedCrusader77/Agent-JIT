// Build each prepared site with Vercel's own CLI and compare the result with the
// release. This runs offline. It needs no account and deploys nothing.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { names } from "./hosting.mjs";
import { verifyHosting } from "./verify-hosting.mjs";

const cli = "vercel@69.12.0";
// Build copies, so a placeholder project link never reaches the release folder.
const temp = await mkdtemp(join(tmpdir(), "agentjit-vercel-"));
const routes = {};

async function files(folder) {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  return entries.filter(e => e.isFile()).map(e => join(e.parentPath, e.name).slice(folder.length + 1)).sort();
}
async function build(name) {
  const source = join("dist/deployment", name), site = join(temp, name);
  await cp(source, site, { recursive: true });
  await mkdir(join(site, ".vercel"));
  await writeFile(join(site, ".vercel/project.json"),
    JSON.stringify({ projectId: "prj_local", orgId: "team_local", settings: { framework: null } }));
  // npx is a command script on Windows, which Node only starts through a shell.
  const child = spawn("npx --yes " + cli + " build --prod", { cwd: site, shell: true, windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, CI: "1", VERCEL_TELEMETRY_DISABLED: "1" } });
  let log = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", chunk => { log = (log + chunk).slice(-4000); });
  const [code] = await once(child, "close");
  assert.equal(code, 0, name + " build failed\n" + log);
  const output = join(site, ".vercel/output");
  routes[name] = JSON.parse(await readFile(join(output, "config.json"), "utf8")).routes;
  // Everything in the release is published unchanged, except the configuration.
  const expected = (await files(source)).filter(path => path !== "vercel.json");
  assert.deepEqual(await files(join(output, "static")), expected, name + " published files");
  for (const path of expected) {
    assert((await readFile(join(source, path))).equals(await readFile(join(output, "static", path))), name + " " + path);
  }
}
function compiled(name, path) {
  const headers = new Headers();
  for (const route of routes[name]) {
    if (route.handle) break;
    if (!new RegExp(route.src).test(path)) continue;
    assert(route.continue && !route.status && !route.dest, "Unexpected route for " + path);
    for (const [key, value] of Object.entries(route.headers)) {
      assert(!headers.has(key), "Two routes set " + key + " on " + path);
      headers.set(key, value);
    }
  }
  return headers;
}
try {
  // Let the first build fill the npx cache before the others read it.
  await build(names[0]);
  await Promise.all(names.slice(1).map(build));
  await verifyHosting(compiled);
} finally { await rm(temp, { recursive: true, force: true }); }
