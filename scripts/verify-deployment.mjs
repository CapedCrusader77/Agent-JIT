import { chromium } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import assert from "node:assert/strict";
import { expect as baseExpect } from "@playwright/test";
import { configuredHeaders } from "./hosting.mjs";
import { configs, origins, published, verifyHosting } from "./verify-hosting.mjs";

const expect = baseExpect.configure({timeout: 30_000});
await verifyHosting();
const { guesthouse: guest, tours, pizza } = origins;
assert(guest && tours && pizza && new Set([guest, tours, pizza]).size === 3);
const roots = new Map([[guest, resolve("dist/deployment/guesthouse")], [tours, resolve("dist/deployment/tours")], [pizza, resolve("dist/deployment/pizza")]]);
const mime = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json",
  ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".txt": "text/plain" };
const seen = [];
const unexpected = [];
let scripted = true;
assert((await readFile("dist/deployment/tours/index.html", "utf8")).includes('href="' + guest + '/"'));
assert((await readFile("dist/deployment/guesthouse/index.html", "utf8")).includes('href="' + tours + '/"'));
assert((await readFile("dist/deployment/pizza/index.html", "utf8")).includes('src="/agentjit-pizza.js"'));
let calls = 0;
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({serviceWorkers: "block", timezoneId: "UTC"});
  page.setDefaultTimeout(60_000);
  page.on("console", m => { if (m.type() === "error") console.error(m.text().slice(0, 240)); });
  page.on("pageerror", error => unexpected.push(error.message));
  page.on("response", res => { if (res.status() >= 400) unexpected.push(res.status() + " " + res.url()); });
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    seen.push(url.origin + url.pathname);
    if (scripted && url.origin === guest && url.pathname === "/fixture/chat/completions") {
      const name = ["marrow_point_harbor_tours", "website_get_tours_state", null, null][calls++];
      const delta = name ? { tool_calls: [{ index: 0, type: "function", id: "call_" + calls,
        function: { name, arguments: JSON.stringify(name.startsWith("marrow") ? { request: "Read tour details" } : {}) } }] } : { content: "Done" };
      return route.fulfill({ contentType: "text/event-stream", body: "data: " + JSON.stringify({
        model: "fixture", choices: [{ delta, finish_reason: name ? "tool_calls" : "stop" }],
      }) + "\n\ndata: [DONE]\n\n" });
    }
    const root = roots.get(url.origin);
    if (!root || route.request().method() !== "GET") {
      unexpected.push(route.request().method() + " " + url.origin);
      return route.abort();
    }
    const mockManifest = scripted && url.origin === guest && url.pathname === "/agent-manifest.json";
    if (published && !mockManifest) return route.continue();
    const path = url.pathname.endsWith("/") ? url.pathname + "index.html" : url.pathname;
    const file = resolve(root, "." + path);
    if (!file.startsWith(root + sep) || !mime[extname(file)]) return route.fulfill({ status: 404 });
    try {
      let body = await readFile(file);
      const site = Object.keys(origins).find(name => origins[name] === url.origin);
      const headers = Object.fromEntries(configuredHeaders(configs[site], url.pathname));
      headers["content-type"] = mime[extname(file)];
      if (mockManifest) {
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
  assert.equal(calls, 4);
  scripted = false;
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
    const input = { day: date, people: 2 };
    const output = await jit.executeSchemaProgram(program, input, AssistantMount.engine, async () => true);
    return {program, input, output};
  });
  assert.equal(typeof selected.output, "string");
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
  // Exercise the actual dashboard bundles, all three permission flows and both
  // postMessage bridges. No provider or manifest override is active here.
  await page.goto(guest + "/dashboard/");
  const button = name => page.getByRole("button", {name, exact:true});
  await expect(page.getByText("Runtime connected")).toBeVisible();
  await button("Compiler studio").click();
  await button("Compile workflow").click();
  await expect(page.getByText("Validation passed")).toBeVisible();
  await button("Run").click();
  await page.getByLabel("arrival", {exact:true}).fill(new Date(Date.now()+80*86400000).toISOString().slice(0,10));
  await page.getByLabel("nights", {exact:true}).fill("3");
  await page.getByLabel("party", {exact:true}).fill("2");
  const run = button("Run workflow");
  await expect(run).toBeDisabled();
  await page.getByLabel(/website_search_rooms/).check();
  await expect(run).toBeDisabled();
  await page.getByLabel(/website_quote_stay/).check();
  await run.click();
  const status = page.getByRole("status").filter({hasText:"0 model calls"});
  await expect(status).toContainText("totalCents");
  async function verifyPeer(title, tool, expected) {
    const frame = page.frameLocator('iframe[title="' + title + '"]');
    for (const approved of [false, true]) {
      await expect(run).toBeDisabled();
      await page.getByLabel(tool).check();
      await run.click();
      await frame.getByRole("button", {name: approved ? "Allow read" : "Decline read"}).click();
      await expect(status).toContainText(approved ? "Workflow completed" : "Permission declined", {timeout:15000});
      if (approved) await expect(status).toContainText(expected);
    }
  }
  await button("Workflow library").click();
  await page.getByLabel("Import workflow").setInputFiles({
    name:"Departures.json", mimeType:"application/json", buffer:Buffer.from(JSON.stringify(selected.program)),
  });
  await page.locator("article").filter({hasText:"Departures"}).getByText("Open runner").click();
  // An imported workflow has no seal. Approving its reads must not be enough to
  // run it until the current tool contracts are reviewed.
  const seal = button("Seal reviewed workflow");
  await expect(seal).toBeDisabled();
  await page.getByLabel(/website_find_departures/).check();
  await expect(run).toBeDisabled();
  await page.getByLabel("I reviewed the current contracts").check();
  await seal.click();
  await expect(seal).toBeHidden();
  await expect(page.getByRole("article", {name:"Workflow governance"})).toBeVisible();
  await page.locator("summary").filter({hasText:"Task input JSON"}).click();
  await page.getByLabel("Task input JSON").fill(JSON.stringify(selected.input));
  await button("Apply input fields").click();
  await verifyPeer("Harbor Tours", /website_find_departures/, selected.output);
  await button("Compiler studio").click();
  await button("Compile Pizza example").click();
  await expect(page.getByText("Validation passed")).toBeVisible();
  await button("Run").click();
  await verifyPeer("Little Oven Pizza", /website_get_restaurant_state/, pizzaSelected);
  assert.deepEqual(unexpected, []);
  console.log(published ? "Public HTTPS" : "Intercepted local HTTPS", "passed all three dashboard workflows, read approvals, refusals and scripted partner consent. No provider contacted.");
} catch (error) {
  console.error("Unexpected requests or errors:",unexpected);
  throw error;
} finally { await browser.close(); }
