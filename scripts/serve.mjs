import { once } from "node:events";
import { readFile, realpath } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, sep } from "node:path";
import { addFrontPage } from "./frontpage.mjs";

const examples = join(import.meta.dirname, "../.upstream/agentic-web/examples");
const bundle = join(import.meta.dirname, "../dist/agentjit.js");
const dashboard = join(import.meta.dirname, "../dist/dashboard");
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

async function site(folder, host, record = false, native = "") {
  const root = await realpath(join(examples, folder));
  const manifest = JSON.parse(await readFile(join(root, "agent-manifest.json"), "utf8"));
  const publicFiles = new Set([
    "/agent-manifest.json", "/agent-mcp.json", "/links.json",
    "/.well-known/nsdeploy.json", "/.well-known/nsdeploy-agent.json",
    ...manifest.networks.map(({ hocon }) => new URL(hocon, `http://${host}/`).pathname),
  ]);

  return async (req, res) => {
    if (req.headers.host !== host) return res.writeHead(403).end();
    if (req.method !== "GET" && req.method !== "HEAD") {
      return res.writeHead(405, { Allow: "GET, HEAD" }).end();
    }
    const [path] = req.url.split("?");
    const url = path === "/" ? "/index.html" : path === "/dashboard" || path === "/dashboard/" ? "/dashboard/index.html" : path;
    const type = types[extname(url)];
    if (!type || !/^\/(?:[\w.-]+\/)*[\w.-]+$/.test(url) || url.includes("..") || url.startsWith("/tests/")) {
      return res.writeHead(404).end();
    }
    try {
      const schema = url === "/agentjit-schema.js";
      const evaluation = url === "/agentjit-eval.js" && process.env.AGENTJIT_EVALUATION_HOST === "1";
      if (url === "/agentjit-eval.js" && !evaluation) return res.writeHead(404).end();
      const inject = record && url === "/agentjit.js";
      const toursInject = native === "tours" && url === "/agentjit-tours.js";
      const pizzaInject = native === "pizza" && url === "/agentjit-pizza.js";
      const ui = record && url.startsWith("/dashboard/");
      const base = ui ? dashboard : root;
      const schemaBundle = join(import.meta.dirname, "../dist/agentjit-schema.js");
      const evaluationBundle = join(import.meta.dirname, "../dist/agentjit-eval.js");
      const toursBundle = join(import.meta.dirname, "../dist/agentjit-tours.js");
      const pizzaBundle = join(import.meta.dirname, "../dist/agentjit-pizza.js");
      const file = await realpath(evaluation ? evaluationBundle : schema ? schemaBundle : toursInject ? toursBundle : pizzaInject ? pizzaBundle : inject ? bundle : join(base, ui ? url.slice(11) : url));
      if (evaluation ? file !== evaluationBundle : schema ? file !== schemaBundle : toursInject ? file !== toursBundle : pizzaInject ? file !== pizzaBundle : inject ? file !== bundle : !file.startsWith(base + sep)) return res.writeHead(403).end();
      let body = await readFile(file);
      if (record && url === "/index.html") {
        body = addFrontPage(body.toString()).replace("</body>", '<script type="module" src="/agentjit.js"></script></body>');
      }
      if (native && url === "/index.html") {
        body = body.toString().replace("</body>", `<script type="module" src="/agentjit-${native}.js"></script></body>`);
      }
      if (type === "application/json" || type.startsWith("text/")) {
        body = body.toString()
          .replaceAll("http://127.0.0.1:8080", guesthouseAddress.origin)
          .replaceAll("http://localhost:8081", toursAddress.origin)
          .replaceAll("http://[::1]:8083", pizzaAddress.origin);
      }
      // Match the official serve_site.mjs public artifact and sandbox policies.
      if (publicFiles.has(url)) res.setHeader("Access-Control-Allow-Origin", "*");
      if (url === "/runtime/sandbox-worker.js") {
        res.setHeader("Content-Security-Policy", "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'");
      }
      res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store", "Content-Length": Buffer.byteLength(body) });
      res.end(req.method === "HEAD" ? undefined : body);
    } catch (error) {
      res.writeHead(error.code === "ENOENT" ? 404 : 500).end();
    }
  };
}

async function listen(handler, host, port) {
  await once(createServer(handler).listen(port, host), "listening");
}

function localOrigin(value, fallback, host) {
  const url = new URL(value ?? fallback);
  if (url.protocol !== "http:" || url.hostname !== host || url.pathname !== "/" || url.search || url.hash)
    throw new Error(`Expected a local ${host} origin`);
  return { origin: url.origin, host: url.host, port: Number(url.port) };
}

const guesthouseAddress = localOrigin(process.env.AGENTJIT_GUESTHOUSE_ORIGIN, "http://127.0.0.1:8080", "127.0.0.1");
const toursAddress = localOrigin(process.env.AGENTJIT_TOURS_ORIGIN, "http://localhost:8081", "localhost");
const pizzaAddress = localOrigin(process.env.AGENTJIT_PIZZA_ORIGIN, "http://localhost:8083", "localhost");
const guesthouse = await site("guesthouse_agentified", guesthouseAddress.host, true);
const tours = await site("harbor_tours_agentified", toursAddress.host, false, "tours");
const pizza = await site("marrow_point_pizza_agentified", pizzaAddress.host, false, "pizza");
await listen(guesthouse, "127.0.0.1", guesthouseAddress.port);
await listen(tours, "127.0.0.1", toursAddress.port);
await listen(pizza, "127.0.0.1", pizzaAddress.port);
try {
  await listen(tours, "::1", toursAddress.port);
} catch (error) {
  if (!["EAFNOSUPPORT", "EADDRNOTAVAIL"].includes(error.code)) throw error;
}
try {
  await listen(pizza, "::1", pizzaAddress.port);
} catch (error) {
  if (!["EAFNOSUPPORT", "EADDRNOTAVAIL"].includes(error.code)) throw error;
}
console.log(`AgentJIT ${guesthouseAddress.origin}/dashboard/  •  Guesthouse ${guesthouseAddress.origin}/  •  Harbor Tours ${toursAddress.origin}/  •  Little Oven Pizza ${pizzaAddress.origin}/`);
