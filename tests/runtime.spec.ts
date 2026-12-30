import { readFile, writeFile } from "node:fs/promises";
import { test, expect, type Page } from "@playwright/test";
import { importTrace } from "../packages/trace-recorder";
import { guesthouse, tours, type Quote } from "../packages/trace-recorder/schema";
import type { Example } from "../packages/compiler";

type Step = [string, Record<string, unknown>] | "quote-lowest" | null;
test.use({ timezoneId: "UTC" });
const today = Date.now();
const day = (n: number) => new Date(today + n * 86400000).toISOString().slice(0, 10);
async function start(page: Page, steps: Step[]) {
  const requests: string[][] = [];
  const peerRequests: string[] = [];
  // Only the model side is scripted. Run the original site's manifest,
  // network, model client, tool dispatch, reviews, bridge and business logic.
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin === tours) peerRequests.push(url.pathname);
    if (![guesthouse, tours].includes(url.origin)) return route.abort();
    if (url.href === guesthouse + "/agent-manifest.json") {
      const manifest = await (await route.fetch()).json();
      manifest.llm_router = { base_url: guesthouse + "/fixture", mock: true };
      return route.fulfill({ json: manifest });
    }
    if (url.pathname !== "/fixture/chat/completions") return route.continue();
    const body = route.request().postDataJSON();
    requests.push((body.tools ?? []).map((t: {function: {name: string}}) => t.function.name));
    let step = steps.shift();
    if (step === undefined) return route.fulfill({ status: 500, body: "Unexpected call" });
    if (step === "quote-lowest") {
      // Independent scripted-model oracle uses the actual preceding tool message.
      const { checkIn, checkOut, guests, freeRooms } = JSON.parse(body.messages.at(-1).content).result;
      const dollars = (room: { price: string }) => parseFloat(room.price.split("$")[1]!.replaceAll(",", ""));
      const [best] = freeRooms.sort((a: {price:string}, b: {price:string}) => dollars(a) - dollars(b));
      step = ["website_quote_stay", { checkIn, checkOut, guests, roomId: best.roomId }];
    }
    const delta = step ? { tool_calls: [{
      index: 0, type: "function", id: "call_" + requests.length,
      function: { name: step[0], arguments: JSON.stringify(step[1]) },
    }] } : { content: "Fixture complete" };
    const chunk = {
      model: "neuro-san-mock-test",
      choices: [{ delta, finish_reason: step ? "tool_calls" : "stop" }],
      usage: { prompt_tokens: 11, completion_tokens: 3, total_tokens: 14 },
    };
    await route.fulfill({ contentType: "text/event-stream", body: "data: " + JSON.stringify(chunk) + "\n\ndata: [DONE]\n\n" });
  });
  await page.goto("/");
  await page.getByRole("checkbox", { name: /Record AgentJIT/ }).check();
  return { requests, peerRequests };
}

function run(page: Page, prompt = "private-input@example.org") {
  return page.evaluate(async text => {
    const { engine } = (window as unknown as {
      __nsweb: { engine: { runTurn(text: string): Promise<unknown> } }
    }).__nsweb;
    await engine.runTurn(text);
  }, prompt);
}

async function download(page: Page) {
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download last trace" }).click();
  const text = await readFile(await (await downloaded).path(), "utf8");
  expect(text).not.toContain("private-input");
  return importTrace(text);
}

test("records full search projections with fresh arguments and provider counters", async ({ page }) => {
  const args = { checkIn: day(41), checkOut: day(44), guests: 1 };
  const name = "website_search_rooms";
  const { requests } = await start(page, [[name, args], null, [name, { ...args, guests: 9 }], null]);
  await run(page);
  const trace = await download(page);
  expect(requests[0]).toContain(name);
  expect(trace.modelCallCount).toBe(requests.length);
  expect(trace.modelCallCount).toBe(2);
  expect(trace.spans.find(s => s.kind === "model_call")).toMatchObject({ mock: true, usage: { total_tokens: 14 } });
  const tool = trace.spans.find(s => s.kind === "tool");
  expect(tool).toMatchObject({ name, outcome: "returned", search: { args, result: { ok: true } } });
  const result = tool?.search?.result;
  expect(result?.ok && result.freeRooms.length).toBeGreaterThan(1);
  await writeFile("test-results/scripted-search.trace.json", JSON.stringify(trace, null, 2));
  await run(page);
  const next = await download(page);
  expect(next.executionId).not.toBe(trace.executionId);
  expect(next.spans.find(s => s.kind === "tool")).toMatchObject({ outcome: "refused", search: { args: { guests: 9 }, result: { ok: false } } });
});

test("a decline prevents peer contact, then explicit approval runs a bridged read", async ({ page }) => {
  const ask: Step = ["marrow_point_harbor_tours", { request: "Read tour details" }];
  const read = "website_get_tours_state";
  const { requests, peerRequests } = await start(page, [ask, null, ask, [read, {}], null, null]);
  const first = run(page);
  await page.locator('.ns-consent button[data-d="decline"]').click();
  await first;
  expect(peerRequests).toEqual([]);
  expect((await download(page)).consent).toMatchObject([{ decision: "decline", origin: tours }]);
  const second = run(page);
  await page.locator('.ns-consent button[data-d="allow"]').click();
  await second;
  const trace = await download(page);
  expect(peerRequests).toContain("/agent-manifest.json");
  expect(peerRequests).toContain("/bridge/action-bridge.html");
  expect(requests[3]).toContain(read);
  expect(trace.consent).toMatchObject([{ decision: "allow", origin: tours }]);
  expect(trace.spans).toContainEqual(expect.objectContaining({ kind: "tool", origin: tours, name: read, outcome: "returned" }));
  expect(trace.modelCallCount).toBe(4);
});

test("the site's booking dialog still owns the decision and private fields stay out", async ({ page }) => {
  const booking = {
    roomId: "garden", checkIn: day(55), checkOut: day(58), guests: 2,
    firstName: "Synthetic", lastName: "Visitor", email: "private-input@example.org", arrival: "3 pm to 5 pm",
  };
  await start(page, [
    ["tidewhistle_bookings", { request: "Prepare a demo booking for review" }],
    ["website_get_house_policies", {}], ["website_place_booking", booking], null, null,
  ]);
  const finished = run(page);
  await page.getByRole("button", { name: "Don't book" }).click();
  await finished;
  const trace = await download(page);
  expect(trace.consent).toMatchObject([{ kind: "action", origin: guesthouse, decision: "decline" }]);
  expect(trace.spans).toContainEqual(expect.objectContaining({ name: "website_place_booking", outcome: "cancelled" }));
  expect(JSON.stringify(trace)).not.toContain("Synthetic");
});

test("a provider failure keeps only the status and does not invent usage", async ({ page }) => {
  await start(page, []);
  await expect(run(page)).rejects.toThrow();
  const trace = await download(page);
  expect(trace).toMatchObject({ status: "error", modelCallCount: 1 });
  const model = trace.spans.find(s => s.kind === "model_call");
  expect(model).toMatchObject({ status: "error", httpStatus: 500 });
  expect(model?.usage).toBeUndefined();
  expect(JSON.stringify(trace)).not.toContain("Unexpected call");
});

test("compiles browser traces and quotes unseen dates twice against changed inventory without inference", async ({ page }) => {
  const stays = [[62, 3, 1], [42, 4, 2], [65, 2, 3], [74, 5, 2]] as const;
  const steps: Step[] = [];
  const examples: Example[] = [];
  for (const [offset, length, guests] of stays) {
    steps.push(["website_search_rooms", { checkIn: day(offset), checkOut: day(offset + length), guests }], "quote-lowest", null);
  }
  const { requests } = await start(page, steps);
  for (const [offset, length, guests] of stays) {
    await run(page, `Search for ${guests} guests arriving ${day(offset)} for ${length} nights and quote the cheapest room without extras.`);
    const trace = await download(page);
    expect(trace.spans.find(s => s.kind === "tool" && s.quote)).toBeDefined();
    examples.push({ input: { arrival: day(offset), nights: length, party: guests }, trace });
  }
  expect(requests).toHaveLength(12);
  const before = requests.length;
  const compiled = await page.evaluate(async samples => {
    const url = "/agentjit.js";
    const api: typeof import("../examples/guesthouse") = await import(url);
    return api.compileWorkflow(samples.slice(0, 3), samples.slice(3));
  }, examples);
  expect(compiled.workflow.steps[1].op).toBe("ARG_MIN");
  expect(compiled.validation.heldOutToolCalls).toBe(2);
  const fixtureWorkflow = await readFile("examples/lowest-price.workflow.json", "utf8");
  expect(compiled.workflow).toEqual(JSON.parse(fixtureWorkflow.replaceAll("http://127.0.0.1:8080", guesthouse)));
  await writeFile("test-results/compiled.workflow.json", JSON.stringify(compiled.workflow, null, 2));

  const input = { arrival: day(12), nights: 2, party: 1 };
  const execute = () => page.evaluate(async ({ json, input }) => {
    const url = "/agentjit.js";
    const api: typeof import("../examples/guesthouse") = await import(url);
    return api.runGuesthouse(api.importWorkflow(json), input);
  }, { json: JSON.stringify(compiled.workflow), input });
  const first = await execute() as Quote;
  expect(first.args).toMatchObject({ checkIn: day(12), checkOut: day(14), guests: 1 });
  expect(first.args.roomId).toBe("harbor-view");
  await page.evaluate(async () => {
    const url = "/js/guesthouse-data.js";
    const { GuesthouseData } = await import(url);
    const suite = GuesthouseData.ROOMS.find((r: { id: string }) => r.id === "net-loft");
    suite.nightlyRate = suite.weekendRate = 5000;
  });
  const second = await execute() as Quote;
  expect(second.args.roomId).toBe("net-loft");
  expect(second.result).not.toEqual(first.result);
  expect(requests).toHaveLength(12);
  await writeFile("test-results/compiler-evidence.json", JSON.stringify({
    source: "Playwright scripted model, official Tidewhistle browser actions",
    training: examples.slice(0, 3), heldOut: examples.slice(3),
    graph: compiled.graph, validation: compiled.validation,
    unseen: { input, first, afterSuiteRateChange: second, additionalModelRequests: requests.length - before },
  }, null, 2));
  await page.evaluate(() => {
    const { engine } = (window as unknown as {
      __nsweb: { engine: { actions: { entries: Map<string, {effect:string}> } } }
    }).__nsweb;
    engine.actions.entries.get(location.origin + "/tidewhistle_guesthouse#search_rooms")!.effect = "write";
  });
  await expect(execute()).rejects.toThrow(/schema changed/);
  expect(requests).toHaveLength(12);
});

async function openRunner(page: Page) {
  await page.locator("#jit-summary").click();
  const workflow = (await readFile("examples/lowest-price.workflow.json", "utf8"))
    .replaceAll("http://127.0.0.1:8080", guesthouse);
  await page.locator("#jit-file").setInputFiles({
    name: "lowest-price.workflow.json", mimeType: "application/json", buffer: Buffer.from(workflow),
  });
  await expect(page.locator("#jit-status")).toContainText("loaded");
}

async function drift(page: Page) {
  await page.evaluate(() => {
    const entries = (window as unknown as {
      __nsweb: { engine: { actions: { entries: Map<string, {inputSchema:{properties:{guests:{maximum:number}}}}> } } }
    }).__nsweb.engine.actions.entries;
    entries.get(location.origin + "/tidewhistle_guesthouse#search_rooms")!.inputSchema.properties.guests.maximum++;
  });
}

test("keyless execution in the unchanged site uses zero provider requests and honors form consent", async ({ page }) => {
  const external: string[] = [];
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin === guesthouse && route.request().method() === "GET") return route.continue();
    external.push(url.origin);
    return route.abort();
  });
  await page.goto("/");
  await openRunner(page);
  const status = page.locator("#jit-status");
  const button = page.locator("#jit-run");
  const checkIn = page.locator("#book-checkIn");
  const original = await checkIn.inputValue();
  await button.click();
  await expect(status).toContainText("completed · 0 model calls");
  const report = JSON.parse(await page.locator("#jit-report").innerText());
  expect(report.events.filter((e: {phase:string}) => e.phase === "ok").map((e: {op:string}) => e.op))
    .toEqual(["TOOL_CALL", "ARG_MIN", "GET_FIELD", "TOOL_CALL", "RETURN"]);
  await writeFile("test-results/keyless-run.json", JSON.stringify(report, null, 2));
  await page.locator("#jit-form").check();
  await button.click();
  const dialog = page.locator("dialog[open]");
  await expect(dialog.locator("pre")).toContainText("fill_booking_form");
  await expect(dialog.locator("pre")).toContainText(guesthouse);
  await expect(dialog.locator("pre")).toContainText(report.output.args.checkIn);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(status).toContainText("declined · 0 model calls");
  await expect(checkIn).toHaveValue(original);
  await button.click();
  await dialog.getByRole("button", { name: "Confirm actions" }).click();
  await expect(status).toContainText("completed · 0 model calls · Booking form filled");
  await expect(checkIn).toHaveValue(report.output.args.checkIn);
  await expect(page.locator("#book-roomId")).toHaveValue(report.output.args.roomId);
  await drift(page);
  await page.locator("#jit-fallback").check();
  await button.click();
  await expect(status).toContainText("No model available");
  expect(external).toEqual([]);
});

test("schema drift offers one tool-free agent turn only after explicit authorization", async ({ page }) => {
  const { requests } = await start(page, [null]);
  await openRunner(page);
  await drift(page);
  const status = page.locator("#jit-status");
  const button = page.locator("#jit-run");
  await button.click();
  await expect(status).toContainText("blocked · 0 model calls");
  await page.locator("#jit-fallback").check();
  page.once("dialog", d => d.dismiss());
  await button.click();
  await expect(status).toContainText("declined · 0 model calls");
  expect(requests).toEqual([]);
  let prompt = "";
  page.once("dialog", d => { prompt = d.message(); return d.accept(); });
  await button.click();
  await expect(status).toContainText("advice · 1 model call");
  expect(prompt).toContain(guesthouse);
  expect(prompt).toContain("Charges may apply");
  expect(requests).toEqual([[]]);
  await expect(page.locator("#jit-report")).toContainText("Fixture complete");
});

test("a permission revoked during review prevents a late confirmation from writing", async ({ page }) => {
  const { requests } = await start(page, []);
  await openRunner(page);
  const field = page.locator("#book-checkIn");
  const original = await field.inputValue();
  await page.locator("#jit-form").check();
  await page.locator("#jit-fallback").check();
  await page.locator("#jit-run").click();
  const confirm = page.locator("dialog[open]").getByRole("button", { name: "Confirm actions" });
  await expect(confirm).toBeVisible();
  await page.evaluate(() => {
    const { engine } = (window as unknown as {
      __nsweb: { engine: { top: { manifest: { actions: { agentTools: string[] } } } } }
    }).__nsweb;
    const actions = engine.top.manifest.actions;
    actions.agentTools = actions.agentTools.filter(name => name !== "fill_booking_form");
  });
  await confirm.click();
  await expect(page.locator("#jit-status")).toContainText("blocked · 0 model calls");
  await expect(field).toHaveValue(original);
  expect(requests).toEqual([]);
});

test("model advice cannot dispatch a proposed write", async ({ page }) => {
  const { requests } = await start(page, [["website_fill_booking_form", {}]]);
  await openRunner(page);
  await drift(page);
  await page.locator("#jit-fallback").check();
  page.once("dialog", d => d.accept());
  await page.locator("#jit-run").click();
  await expect(page.locator("#jit-status")).toContainText("blocked · 1 model call");
  expect(requests).toEqual([[]]);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
});
