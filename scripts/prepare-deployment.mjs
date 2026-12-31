import { cp, mkdir, readdir, readFile, writeFile, rm } from "node:fs/promises";
import { join, extname, sep } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { hostingSite, readOrigins } from "./hosting.mjs";
import { writeNotices } from "./third-party.mjs";

const origins = readOrigins();
const { guesthouse: guest, tours, pizza } = origins;
const hosting = [];
// Only distribute reviewed files. A local scratch JSON file next to a manifest
// must never become public merely because it has an allowed extension.
const upstream = ".upstream/agentic-web";
const git = (...args) => execFileSync("git", ["-C", upstream, ...args], {encoding:"utf8"}).trimEnd();
if (git("rev-parse", "HEAD") !== "7d00d2bb923befe3646601a513a8fcd0c816bb74" ||
    git("diff", "--name-only", "HEAD", "--", "LICENSE", "examples")) {
  throw Error("Restore the reviewed Agentic Web starter revision before packaging");
}
const tracked = new Set(git("ls-files", "-z", "--", "examples").split("\0"));
// Bind both the compiled JS and the partner metadata to identical origins.
for (const [name, value] of Object.entries(origins)) {
  process.env["AGENTJIT_" + name.toUpperCase() + "_ORIGIN"] = value;
}
await rm("dist/deployment", { recursive: true, force: true });
const build = spawnSync(process.execPath, ["scripts/build.mjs", "--deployment"], { stdio: "inherit", env: process.env });
if (build.status !== 0) process.exit(build.status ?? 1);
const replacements = [
  ["http://127.0.0.1:8080", guest], ["http://localhost:8081", tours], ["http://[::1]:8083", pizza],
];
const textTypes = new Set([".html", ".js", ".mjs", ".css", ".json", ".txt", ".svg"]);
const allowed = new Set([...textTypes, ".woff2"]);
function rewrite(value) {
  if (typeof value === "string") {
    for (const [from, to] of replacements) value = value.replaceAll(from, to);
    return value;
  }
  if (Array.isArray(value)) return value.map(rewrite).filter(v => v !== undefined);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => {
    const key = rewrite(k), item = rewrite(v);
    return [key, item];
  }));
  return value;
}
async function copySite(folder, name) {
  const source = join(".upstream/agentic-web/examples", folder);
  const dest = join("dist/deployment", name);
  async function walk(relative = "") {
    await mkdir(join(dest, relative), { recursive: true });
    for (const entry of await readdir(join(source, relative), { withFileTypes: true })) {
      if (["tests", "node_modules", ".git"].includes(entry.name) || entry.isSymbolicLink()) continue;
      const rel = join(relative, entry.name);
      if (entry.isDirectory()) { await walk(rel); continue; }
      if (!entry.isFile() || !allowed.has(extname(entry.name)) ||
          !tracked.has("examples/" + folder + "/" + rel.split(sep).join("/"))) continue;
      const from = join(source, rel), to = join(dest, rel), ext = extname(entry.name);
      if (!textTypes.has(ext)) { await cp(from, to); continue; }
      let body = await readFile(from, "utf8");
      if (ext === ".json") body = JSON.stringify(rewrite(JSON.parse(body)), null, 2) + "\n";
      else {
        for (const [old, next] of replacements) body = body.replaceAll(old, next);
        if (ext === ".html") {
          body = body.replaceAll("https://harbortours.example.com/", tours + "/");
          body = body.replaceAll("https://tidewhistle.example.com/", guest + "/");
          body = body.replaceAll("https://littleoven.example.com/", pizza + "/");
        }
      }
      if (name === "guesthouse" && rel === "index.html")
        body = body.replace("</body>", '<script type="module" src="/agentjit.js"></script></body>');
      if (name === "tours" && rel === "index.html")
        body = body.replace("</body>", '<script type="module" src="/agentjit-tours.js"></script></body>');
      if (name === "pizza" && rel === "index.html")
        body = body.replace("</body>", '<script type="module" src="/agentjit-pizza.js"></script></body>');
      await writeFile(to, body);
    }
  }
  await walk();
  const output = "dist/deployment/build";
  await cp(join(output, "agentjit-schema.js"), join(dest, "agentjit-schema.js"));
  if (name === "guesthouse") {
    await cp(join(output, "agentjit.js"), join(dest, "agentjit.js"));
    await cp(join(output, "dashboard"), join(dest, "dashboard"), { recursive: true });
  }
  if (name !== "guesthouse") await cp(join(output, "agentjit-" + name + ".js"), join(dest, "agentjit-" + name + ".js"));
  const manifest = JSON.parse(await readFile(join(dest, "agent-manifest.json"), "utf8"));
  hosting.push(hostingSite(name, origins, manifest));
  await writeNotices(dest, name);
  const siteOrigin = new URL({ guesthouse: guest, tours, pizza }[name]);
  const config = [
    "# Install on the TLS terminating nginx server. Replace certificate paths and root.",
    "server {",
    "  listen " + (siteOrigin.port || "443") + " ssl;",
    "  server_name " + siteOrigin.hostname + ";",
    "  ssl_certificate /etc/ssl/agentjit/fullchain.pem;",
    "  ssl_certificate_key /etc/ssl/agentjit/privkey.pem;",
    "  root /srv/agentjit/" + name + ";",
    "  include /etc/nginx/mime.types;",
    "  location = /runtime/sandbox-worker.js {",
    '    add_header Content-Security-Policy "default-src \'none\'; script-src blob:; connect-src \'none\'; worker-src \'none\'" always;',
    "    try_files $uri =404;",
    "  }",
    "  location ~ ^/(agent-manifest\\.json|agent-mcp\\.json|links\\.json|[^/]+\\.network\\.json|\\.well-known/nsdeploy(?:-agent)?\\.json)$ {",
    '    add_header Access-Control-Allow-Origin "*" always;',
    "    try_files $uri =404;",
    "  }",
    "  location / { try_files $uri $uri/ =404; }",
    "}", "",
  ].join("\n");
  await writeFile(join("dist/deployment", name + ".nginx.conf"), config);
}
await copySite("guesthouse_agentified", "guesthouse");
await copySite("harbor_tours_agentified", "tours");
await copySite("marrow_point_pizza_agentified", "pizza");
await writeFile("dist/deployment/origins.json", JSON.stringify({ guest, tours, pizza }, null, 2) + "\n");
await writeFile("dist/deployment/firebase.json", JSON.stringify({hosting}, null, 2) + "\n");
// Avoid the need for an account or real deployment targets in the local emulator.
const local = {
  hosting: hosting.map(({target, ...config}) => ({site: "demo-agentjit-" + target, ...config})),
  emulators: { hosting: { host: "127.0.0.1", port: 15500 }, ui: { enabled: false } },
};
await writeFile("dist/deployment/firebase.emulator.json", JSON.stringify(local, null, 2) + "\n");
console.log("Prepared Firebase Hosting sites and nginx templates under dist/deployment. No deployment performed.");
