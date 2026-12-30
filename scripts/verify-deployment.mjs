import { chromium } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import assert from "node:assert/strict";

// Exercise the prepared static files at HTTPS origins without contacting them.
// The route supplies the same CORS and worker headers as the nginx template.
const { guest, tours, pizza } = JSON.parse(await readFile("dist/deployment/origins.json", "utf8"));
assert(guest && tours && pizza && new Set([guest, tours, pizza]).size === 3);
const roots = new Map([[guest, resolve("dist/deployment/guesthouse")], [tours, resolve("dist/deployment/tours")], [pizza, resolve("dist/deployment/pizza")]]);
const mime = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json",
  ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".txt": "text/plain" };
const seen = [];
assert((await readFile("dist/deployment/tours/index.html", "utf8")).includes('href="' + guest + '/"'));
assert((await readFile("dist/deployment/guesthouse/index.html", "utf8")).includes('href="' + tours + '/"'));
assert((await readFile("dist/deployment/pizza/index.html", "utf8")).includes('src="/agentjit-pizza.js"'));
let calls = 0;
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    seen.push(url.origin + url.pathname);
    if (url.origin === guest && url.pathname === "/fixture/chat/completions") {
      const name = ["marrow_point_harbor_tours", "website_get_tours_state", null, null][calls++];
      const delta = name ? { tool_calls: [{ index: 0, type: "function", id: "call_" + calls,
        function: { name, arguments: JSON.stringify(name.startsWith("marrow") ? { request: "Read tour details" } : {}) } }] } : { content: "Done" };
      return route.fulfill({ contentType: "text/event-stream", body: "data: " + JSON.stringify({
        model: "fixture", choices: [{ delta, finish_reason: name ? "tool_calls" : "stop" }],
      }) + "\n\ndata: [DONE]\n\n" });
    }
    const root = roots.get(url.origin);
    if (!root) return route.abort();
    const path = url.pathname === "/" ? "/index.html" : url.pathname;
    const file = resolve(root, "." + path);
    if (!file.startsWith(root + sep) || !mime[extname(file)]) return route.fulfill({ status: 404 });
    try {
      let body = await readFile(file);
      const headers = { "Content-Type": mime[extname(file)] };
      const origin = route.request().headers().origin;
      if (/^\/(agent-manifest\.json|agent-mcp\.json|links\.json|[^/]+\.network\.json|\.well-known\/nsdeploy(?:-agent)?\.json)$/.test(path))
        headers["Access-Control-Allow-Origin"] = "*";
      if (path === "/runtime/sandbox-worker.js")
        headers["Content-Security-Policy"] = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";
      if (url.origin === guest && path === "/agent-manifest.json") {
        const json = JSON.parse(body.toString());
        json.llm_router = { base_url: guest + "/fixture", mock: true };
        body = Buffer.from(JSON.stringify(json));
      }
      return route.fulfill({ status: 200, headers, body });
    } catch { return route.fulfill({ status: 404 }); }
  });
  await page.goto(guest + "/");
  const pizzaManifest = await page.evaluate(async origin => {
    const response = await fetch(origin + "/agent-manifest.json");
    return { ok: response.ok, networks: (await response.json()).networks };
  }, pizza);
  assert(pizzaManifest.ok && pizzaManifest.networks.length > 0);
  await page.evaluate(async () => {
    await import("/agentjit-schema.js");
    const { AssistantMount } = await import("/site.js");
    if (!AssistantMount.engine) throw new Error("Guesthouse runtime did not mount");
    const jit = await import("/agentjit-schema.js");
    const start = new Date(Date.now() + 86400000 * 20).toISOString().slice(0, 10);
    const end = new Date(Date.now() + 86400000 * 23).toISOString().slice(0, 10);
    const program = { version: 2, steps: [{ op: "call", tool: "website_search_rooms", args: {
      checkIn: { source: "input", path: ["start"] }, checkOut: { source: "input", path: ["end"] },
      guests: { source: "input", path: ["people"] },
    } }], output: { kind: "call", index: 0 } };
    const input = { start, end, people: 2 };
    let declined = false;
    try { await jit.executeSchemaProgram(program, input, AssistantMount.engine, async () => false); }
    catch { declined = true; }
    if (!declined) throw new Error("Permission decline was ignored");
    const result = await jit.executeSchemaProgram(program, input, AssistantMount.engine, async () => true);
    if (!Array.isArray(result.rooms)) throw new Error("Guesthouse read failed");
  });
  assert.equal(seen.some(s => s.startsWith(tours)), false);
  const begin = () => page.evaluate(() => {
    window.__verifyTurn = window.__nsweb.engine.runTurn("Read the tour details");
  });
  await begin();
  await page.locator('.ns-consent button[data-d="decline"]').click();
  await page.evaluate(() => window.__verifyTurn);
  assert.equal(seen.some(s => s.startsWith(tours)), false);
  calls = 0;
  await begin();
  await page.locator('.ns-consent button[data-d="allow"]').click();
  await page.evaluate(() => window.__verifyTurn);
  assert(seen.includes(tours + "/agent-manifest.json"));
  assert(seen.includes(tours + "/bridge/action-bridge.html"));
  await page.goto(tours + "/");
  const selected = await page.evaluate(async () => {
    const jit = await import("/agentjit-schema.js");
    const { AssistantMount } = await import("/site.js");
    const date = new Date(Date.now() + 86400000 * 20).toISOString().slice(0, 10);
    const program = { version: 2, steps: [
      { op: "call", tool: "website_find_departures", args: {
        date: { source: "input", path: ["day"] }, adults: { source: "input", path: ["people"] },
        children: { source: "constant", value: 0 }, under4s: { source: "constant", value: 0 },
      } },
      { op: "select", call: 0, list: "departures", by: "priceCents", mode: "min", tieField: "tourId" },
    ], output: { kind: "selection", index: 1, field: "tourId" } };
    return jit.executeSchemaProgram(program, { day: date, people: 2 }, AssistantMount.engine, async () => true);
  });
  assert.equal(typeof selected, "string");
  await page.goto(pizza + "/");
  const pizzaSelected = await page.evaluate(async () => {
    const jit = await import("/agentjit-schema.js");
    const { AssistantMount } = await import("/site.js");
    const program = { version: 2, steps: [
      { op: "call", tool: "website_get_restaurant_state", args: {} },
      { op: "select", call: 0, list: "menu", by: "priceCents", mode: "min", tieField: "id" },
    ], output: { kind: "selection", index: 1, field: "id" } };
    let declined = false;
    try { await jit.executeSchemaProgram(program, {}, AssistantMount.engine, async () => false); }
    catch { declined = true; }
    if (!declined) throw new Error("Pizza permission decline was ignored");
    return jit.executeSchemaProgram(program, {}, AssistantMount.engine, async () => true);
  });
  assert.equal(typeof pizzaSelected, "string");
  console.log("Prepared HTTPS sites passed static asset, guesthouse, Tours and Pizza reads, and cross-origin consent checks with a scripted provider.");
} finally { await browser.close(); }
