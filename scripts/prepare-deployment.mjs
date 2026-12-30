import { cp, mkdir, readdir, readFile, writeFile, rm } from "node:fs/promises";
import { join, extname } from "node:path";
import { spawnSync } from "node:child_process";

function origin(name) {
  const value = process.env[name];
  if (!value) throw new Error("Set " + name + " to a public HTTPS origin");
  const u = new URL(value);
  if (u.protocol !== "https:" || u.username || u.password || u.pathname !== "/" || u.search || u.hash ||
      !/^[a-z0-9.-]+(?::\d+)?$/i.test(u.host) || !u.hostname.includes(".") ||
      /^\d+(?:\.\d+){3}$/.test(u.hostname) || /(^localhost\.|\.(localhost|local|internal)$)/i.test(u.hostname))
    throw new Error(name + " must be a public HTTPS origin");
  return u.origin;
}
const guest = origin("AGENTJIT_GUESTHOUSE_ORIGIN");
const tours = origin("AGENTJIT_TOURS_ORIGIN");
const pizza = process.env.AGENTJIT_PIZZA_ORIGIN ? origin("AGENTJIT_PIZZA_ORIGIN") : null;
if (new Set([guest, tours, ...(pizza ? [pizza] : [])]).size !== (pizza ? 3 : 2)) throw new Error("Origins must be distinct");
const build = spawnSync(process.execPath, ["scripts/build.mjs"], { stdio: "inherit", env: process.env });
if (build.status !== 0) process.exit(build.status ?? 1);
const replacements = [
  ["http://127.0.0.1:8080", guest], ["http://localhost:8081", tours], ["http://[::1]:8083", pizza],
];
const textTypes = new Set([".html", ".js", ".mjs", ".css", ".json", ".txt", ".svg"]);
const allowed = new Set([...textTypes, ".woff2"]);
function rewrite(value) {
  if (typeof value === "string") {
    if (!pizza && value.includes(replacements[2][0])) return undefined;
    for (const [from, to] of replacements) if (to) value = value.replaceAll(from, to);
    return value;
  }
  if (Array.isArray(value)) return value.map(rewrite).filter(v => v !== undefined);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).flatMap(([k, v]) => {
    const key = rewrite(k), item = rewrite(v);
    return key === undefined || item === undefined ? [] : [[key, item]];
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
      if (!entry.isFile() || !allowed.has(extname(entry.name))) continue;
      const from = join(source, rel), to = join(dest, rel), ext = extname(entry.name);
      if (!textTypes.has(ext)) { await cp(from, to); continue; }
      let body = await readFile(from, "utf8");
      if (ext === ".json") body = JSON.stringify(rewrite(JSON.parse(body)), null, 2) + "\n";
      else {
        if (!pizza) body = body.split("\n").filter(line => !line.includes(replacements[2][0])).join("\n");
        for (const [old, next] of replacements) if (next) body = body.replaceAll(old, next);
        if (ext === ".html") {
          body = body.replaceAll("https://harbortours.example.com/", tours + "/");
          body = body.replaceAll("https://tidewhistle.example.com/", guest + "/");
          body = pizza ? body.replaceAll("https://littleoven.example.com/", pizza + "/")
            : body.replace(/<a href="https:\/\/littleoven\.example\.com\/">([^<]+)<\/a>/g, "<span>$1</span>");
        }
      }
      if (name === "guesthouse" && rel === "index.html")
        body = body.replace("</body>", '<script type="module" src="/agentjit.js"></script></body>');
      if (name === "tours" && rel === "index.html")
        body = body.replace("</body>", '<script type="module" src="/agentjit-tours.js"></script></body>');
      await writeFile(to, body);
    }
  }
  await walk();
  await cp("dist/agentjit-schema.js", join(dest, "agentjit-schema.js"));
  if (name === "guesthouse") {
    await cp("dist/agentjit.js", join(dest, "agentjit.js"));
    await cp("dist/dashboard", join(dest, "dashboard"), { recursive: true });
  }
    if (name === "tours") await cp("dist/agentjit-tours.js", join(dest, "agentjit-tours.js"));
  const siteOrigin = new URL(name === "guesthouse" ? guest : tours);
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
await rm("dist/deployment", { recursive: true, force: true });
await mkdir("dist/deployment", { recursive: true });
await copySite("guesthouse_agentified", "guesthouse");
await copySite("harbor_tours_agentified", "tours");
await writeFile("dist/deployment/origins.json", JSON.stringify({ guest, tours, pizza }, null, 2) + "\n");
console.log("Prepared static sites and nginx templates under dist/deployment. No deployment performed.");
