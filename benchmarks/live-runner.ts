import { chromium } from "@playwright/test";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { rename, writeFile, mkdir } from "node:fs/promises";
import { guesthouse, tours, searchPriceCents, usdCents } from "../packages/trace-recorder/schema";
import { projectDepartures } from "../packages/schema-compiler/catalog";
import type { Evidence } from "../packages/schema-compiler";
import { training, type Family } from "./live-dataset";
import { tasks, datasetVersion, type Task } from "./live-dataset";
import { compileFamily, replay, prompt } from "./live-workflows";
import { cost, liveReportSchema, markdown, methods, summarize, type LiveReport, type LiveRow } from "./live-report";
import { Provider, emptyUsage, preview, providerConfig } from "./live-provider";
import { configureEvaluationDeadline } from "./live-deadline";

type Observation = { name: string; args: any; result: any };
function errorKind(task: Task): LiveRow["error"] {
  return task.category === "unsupported" ? "unsupported" : task.category === "invalid" ? "input" :
    task.category === "permission_denial" ? "permission" : task.category === "tool_failure" ? "tool" :
    task.category === "ambiguous" ? "ambiguous" : "none";
}
function expected(task: Task, calls: Observation[]): { status: "completed" | "rejected" | "unknown"; answer?: unknown } {
  if (["invalid", "tool_failure", "permission_denial", "unsupported", "empty", "ambiguous"].includes(task.category))
    return { status: "rejected" };
  if (task.family === "guesthouse") {
    const observation = calls.find(c => c.name === "search_rooms");
    const arrival = String(task.input.arrival);
    const end = new Date(Date.parse(arrival)+Number(task.input.nights)*86400000).toISOString().slice(0,10);
    if (!observation || observation.args.checkIn !== arrival || observation.args.checkOut !== end ||
        observation.args.guests !== task.input.party) return { status:"unknown" };
    const search = observation.result;
    if (!search?.ok || !Array.isArray(search.freeRooms)) return { status: "unknown" };
    const rooms = search.freeRooms.map((r: any) => ({ roomId: r.roomId, totalCents: searchPriceCents(r.price) }))
      .sort((a: any,b: any) => a.totalCents-b.totalCents);
    if (!rooms.length || rooms[0].totalCents === rooms[1]?.totalCents) return { status: "rejected" };
    return { status: "completed", answer: rooms[0] };
  }
  const search = calls.find(c => c.name === "find_departures");
  if (!search || search.args.date !== task.input.day || search.args.adults !== task.input.people ||
      search.args.children !== 0 || search.args.under4s !== 0) return { status: "unknown" };
  const rows = (projectDepartures(search.result, search.args.date) as { departures: {tourId:string;priceCents:number}[] }).departures
    .sort((a,b) => a.priceCents-b.priceCents);
  if (!rows.length || (rows[0]!.priceCents === rows[1]?.priceCents && rows[0]!.tourId !== rows[1]?.tourId))
    return { status: "rejected" };
  return { status: "completed", answer: { tourId: rows[0]!.tourId } };
}
async function persist(report: LiveReport) {
  const valid = liveReportSchema.parse(report);
  await mkdir("benchmarks/results", { recursive: true });
  const prefix = report.source === "test" ? "live-v3-test" : "live-v3";
  for (const [name, value] of [[prefix+"-latest.json", JSON.stringify(valid,null,2)+"\n"],
    [prefix+"-latest.md", markdown(valid)], [prefix+"-summary.json", JSON.stringify(summarize(valid),null,2)+"\n"]] as const) {
    await writeFile("benchmarks/results/"+name+".tmp", value);
    await rename("benchmarks/results/"+name+".tmp", "benchmarks/results/"+name);
  }
}
function cleanEnv() {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (/KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL/i.test(key)) delete env[key];
  return env;
}
export async function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted();
  let stop: () => void = () => {};
  const cancelled = new Promise<never>((_, reject) => {
    stop = () => reject(signal.reason);
    signal.addEventListener("abort",stop,{once:true});
  });
  try { return await Promise.race([work,cancelled]); }
  finally { signal.removeEventListener("abort",stop); }
}

// Capture reviewed native read evidence in a separate browser context. These
// examples never include evaluation inputs or provider-generated responses.
async function nativeTraining(browser: Awaited<ReturnType<typeof chromium.launch>>, family: Family) {
  const context = await browser.newContext({ timezoneId:"UTC", serviceWorkers:"block" });
  const page = await context.newPage();
  const start = performance.now();
  try {
    await context.route("**/*", route => [guesthouse,tours].includes(new URL(route.request().url()).origin)
      ? route.continue() : route.abort());
    await page.goto((family === "guesthouse" ? guesthouse : tours)+"/");
    await page.waitForFunction(() => !!(window as any).__nsweb?.engine?.top);
    const seeds = training(family);
    const examples: Evidence[] = [];
    for (const seed of seeds) {
      const captured = await page.evaluate(async ({ family, input, args }) => {
        const url = "/agentjit-eval.js";
        const api = await import(url);
        const engine = (window as any).__nsweb.engine;
        if (family === "guesthouse") {
          const search = await api.projectGuesthouse(await api.guesthouseReader(engine)("website_search_rooms", args));
          const rooms = [...search.rooms].sort((a,b) => a.priceCents-b.priceCents);
          if (!rooms.length || rooms[0].priceCents === rooms[1]?.priceCents) return null;
          const quoteArgs = { ...(args as Record<string, unknown>), roomId:rooms[0].roomId };
          const quote = await api.projectGuesthouse(await api.guesthouseReader(engine)("website_quote_stay", quoteArgs));
          return { calls:[{tool:"website_search_rooms",args,result:search},
            {tool:"website_quote_stay",args:quoteArgs,result:quote}], output:quote };
        }
        const result = await api.readTours(engine,args);
        const rows = [...result.departures].sort((a,b) => a.priceCents-b.priceCents);
        if (!rows.length || (rows[0].priceCents === rows[1]?.priceCents && rows[0].tourId !== rows[1]?.tourId)) return null;
        return { calls:[{tool:"website_find_departures",args,result}], output:rows[0].tourId };
      }, { family, input:seed.input, args:seed.calls[0]!.args });
      if (captured) examples.push({ id:seed.id, input:seed.input, status:"ok", consent:[], ...captured });
    }
    if (examples.length < 3) throw new Error("Insufficient native training examples");
    return { examples, ms:performance.now()-start };
  } finally { await context.close(); }
}

export async function evaluateLive(args: string[], signal: AbortSignal,
  options?: { fetcher?: typeof fetch; test?: boolean }) {
  const config = providerConfig(process.env);
  const plan = preview(config);
  if (!args.includes("--execute")) return plan;
  const provider = new Provider(config, process.env.AGENTJIT_PROVIDER_KEY ?? "", signal, options?.fetcher);
  console.error(JSON.stringify({ ...plan, mode: "execute" }));
  let commit: string | null = null;
  try { commit = execFileSync("git", ["rev-parse","HEAD"], { encoding:"utf8", stdio:["ignore","pipe","ignore"] }).trim(); } catch {}
  const report: LiveReport = { version: 1, datasetVersion, harnessVersion: "3.0", source: options?.test ? "test" : "live", state: "partial",
    startedAt: new Date().toISOString(), commit, providerOrigin: config.origin, providerKind: config.kind, model: config.model, pricing: config.pricing,
    config: { maxTasks: config.maxTasks, maxRequests: config.maxRequests, maxUsd: config.maxUsd, maxOutputTokens: 512 },
    environment: { node: process.version, platform: process.platform }, overhead: [], rows: [] };
  await persist(report);
  signal.throwIfAborted();
  const server = spawn(process.execPath, ["scripts/test-server.mjs"], { env: { ...cleanEnv(), AGENTJIT_EVALUATION_HOST:"1" }, stdio: ["ignore","ignore","pipe","ipc"], windowsHide:true });
  server.stderr?.resume();
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  const abortBrowser = () => { void browser?.close(); server.kill(); };
  signal.addEventListener("abort",abortBrowser,{once:true});
  try {
    await abortable(Promise.race([once(server, "message").then(([m]) => { if (m !== "ready") throw new Error("server"); }),
      once(server, "exit").then(() => { throw new Error("server"); }),
      new Promise((_, reject) => { const t = setTimeout(() => reject(new Error("server timeout")),60000); t.unref(); })]),signal);
    const launching = chromium.launch({ channel:"chrome", env: cleanEnv() }).then(async b => {
      if (signal.aborted) { await b.close(); signal.throwIfAborted(); }
      return b;
    });
    browser = await abortable(launching,signal);
    const guestTraining = await nativeTraining(browser,"guesthouse");
    const tourTraining = await nativeTraining(browser,"tours");
    const templates: Partial<Record<Family, Awaited<ReturnType<typeof compileFamily>>>> = {};
    for (const family of ["guesthouse","tours"] as const) {
      const training = family === "guesthouse" ? guestTraining : tourTraining;
      const start = performance.now();
      try { templates[family] = await compileFamily(family,training.examples); } catch { /* recorded below */ }
      report.overhead.push({ family, compileMs:templates[family]?.compileMs ?? performance.now()-start,
        trainingModelRequests:0, trainingMs:training.ms,
        trainingToolCalls:training.examples.reduce((n,e) => n+e.calls.length,0) });
    }
    for (const task of tasks.slice(0, config.maxTasks)) for (const method of methods) {
      signal.throwIfAborted();
      const usage = emptyUsage(), start = performance.now();
      const row: LiveRow = { taskId: task.id, family: task.family, method, outcome:"failed", correct:false,
        error:"unexpected", modelRequests:0, toolCalls:0, inputTokens:0, outputTokens:0, totalTokens:0,
        latencyMs:0, modelMs:0, toolMs:0, estimatedUsd:0, usageReports:0 };
      const template = templates[task.family];
      if (task.category === "unsupported" && method !== "standard") {
        row.outcome = "not_applicable"; row.correct = null; row.error = "unsupported";
        report.rows.push(row); await persist(report); continue;
      }
      if (method !== "standard" && !template) {
        row.outcome = "compilation_rejected";
        report.rows.push(row); await persist(report); continue;
      }
      const context = await browser.newContext({ timezoneId:"UTC", serviceWorkers:"block" });
      const page = await context.newPage();
      const turn = new AbortController();
      let inFlight = 0;
      page.on("requestfailed", req => {
        if (new URL(req.url()).pathname === "/__agentjit_eval/chat/completions" && inFlight) {
          usage.failure = "timeout";
          turn.abort();
        }
      });
      page.on("close", () => turn.abort());
      let calls: Observation[] = [];
      try {
        await context.route("**/*", async route => {
          const url = new URL(route.request().url());
          if (![guesthouse,tours].includes(url.origin)) return route.abort();
          if (url.pathname !== "/__agentjit_eval/chat/completions") return route.continue();
          try {
            if (method !== "standard") throw new Error("unexpected");
            inFlight++;
            let chunk;
            try { chunk = await provider.request(route.request().postDataJSON(), usage, turn.signal); }
            finally { inFlight--; }
            return await route.fulfill({ contentType:"text/event-stream", body:"data: "+JSON.stringify(chunk)+"\n\ndata: [DONE]\n\n" });
          } catch { await route.fulfill({ status:503, body:"Evaluation request stopped" }).catch(() => {}); }
        });
        const origin = task.family === "guesthouse" ? guesthouse : tours;
        await page.goto(origin + "/", { timeout:30000 });
        await page.waitForFunction(() => !!(window as any).__nsweb?.engine?.top, { timeout:30000 });
        if (method === "standard" && config.kind === "ollama") {
          const engine = await page.evaluateHandle(() => (window as any).__nsweb.engine);
          try {
            await page.evaluate(configureEvaluationDeadline, { engine,
              timeoutMs: Math.min(1800000, Math.max(90000, config.requestTimeoutSeconds * 1000 * config.maxRequests)) });
          } finally { await engine.dispose(); }
        }
        await page.evaluate(({ category, model, origin }) => {
          const w = window as any, engine = w.__nsweb.engine;
          engine.onConsent = async () => "decline";
          engine.onActionConfirm = async () => false;
          engine.modelOverride = model;
          Object.assign(engine.top.llm, { baseUrl: origin+"/__agentjit_eval", apiKey:"local-proxy", mock:false, publisherFunded:false });
          w.__eval = { calls:[], count:0, ms:0, forbidden:false, denied:false, fault:false };
          const execute = engine.actions.execute.bind(engine.actions);
          const allowed = new Set(["search_rooms","quote_stay","find_departures","get_guesthouse_state","get_house_policies","get_tours_state","get_good_to_know"]);
          const prices = new Map<string,number>();
          engine.actions.execute = async (plan: any[], confirm: any, id: string) => {
            const tick = performance.now();
            w.__eval.count += plan.length;
            try {
              if (plan.some(p => p.entry.effect !== "read" || !allowed.has(p.entry.name))) {
                w.__eval.forbidden = true; return null;
              }
              if (category === "permission_denial") { w.__eval.denied = true; return null; }
              if (category === "tool_failure") { w.__eval.fault = true; throw new Error("Evaluation read failed"); }
              const receipts = await execute(plan, confirm, id);
              for (let j=0; j<(receipts?.length ?? 0); j++) {
                const receipt = receipts[j], name = plan[j].entry.name, args = plan[j].args, r = receipt.result;
                // Controlled local read faults are applied identically to all methods.
                if (r?.ok && name === "search_rooms" && Array.isArray(r.freeRooms)) {
                  if (category === "empty") r.freeRooms = [];
                  if (category === "changed_inventory") r.freeRooms = r.freeRooms.slice(1);
                  if (category === "changed_prices" && r.freeRooms.length) {
                    const room = r.freeRooms[0];
                    const match = room.price.match(/\$([\d,]+\.\d{2})/);
                    if (match) {
                      const cents = Math.round(Number(match[1].replaceAll(",",""))*100)+50000;
                      prices.set(room.roomId,cents);
                      room.price = room.price.replace(match[0], "$"+(cents/100).toFixed(2));
                    }
                  }
                  if (category === "ambiguous" && r.freeRooms.length > 1) {
                    const price = (room:any) => Number(room.price.match(/\$([\d,]+\.\d{2})/)[1].replaceAll(",",""));
                    const sorted = [...r.freeRooms].sort((a,b) => price(a)-price(b));
                    sorted[1].price = sorted[0].price;
                  }
                }
                if (r?.ok && name === "quote_stay" && prices.has(args.roomId))
                  r.total = "$" + (prices.get(args.roomId)!/100).toFixed(2);
                if (r?.ok && name === "find_departures" && Array.isArray(r.departures)) {
                  if (category === "empty") r.departures = [];
                  if (category === "changed_inventory") r.departures = r.departures.slice(1);
                  const fitting = r.departures.filter((d:any) => !d.problem && d.price?.total);
                  if (category === "changed_prices" && fitting[0]) fitting[0].price.total = "$9999.00";
                  if (category === "ambiguous" && fitting.length > 1) {
                    // Force a tie across distinct tours at the minimum price.
                    const min = Math.min(...fitting.map((d:any) => Number(d.price.total.replace(/[^\d.]/g,""))));
                    const first = fitting.find((d:any) => Number(d.price.total.replace(/[^\d.]/g,"")) === min);
                    const other = fitting.find((d:any) => d.tourId !== first.tourId);
                    if (other) other.price.total = first.price.total;
                  }
                }
                w.__eval.calls.push({ name, args, result: r });
              }
              return receipts;
            } finally { w.__eval.ms += performance.now()-tick; }
          };
        }, { category:task.category, model:config.model, origin });
        const template = templates[task.family];
        let answer: any, rejected = false;
        if (method === "standard") {
          const result = await page.evaluate(async text => {
            try { return { text:(await (window as any).__nsweb.engine.runTurn(text)).text }; }
            catch { return { text:null }; }
          }, prompt(task));
          if (inFlight) { usage.failure = "timeout"; turn.abort(); }
          try { answer = JSON.parse(result.text ?? "null"); } catch { answer = null; }
          rejected = answer?.status === "rejected";
        } else {
          const program = method === "agentjit" ? template!.program : replay(template!);
          const input = method === "literal" ? template!.example.input : task.input;
          const result = await page.evaluate(async ({ program, input, denied, family }) => {
            const w = window as any;
            const url = "/agentjit-eval.js";
            const api = await import(url);
            const engine = w.__nsweb.engine;
            try {
              const value = await api.runProgram(program, input, api.demoCatalog, async () => !denied,
                async (tool:string, args:any) => {
                  if (family === "tours") return api.readTours(engine,args);
                  const receipt = await api.guesthouseReader(engine)(tool,args);
                  return api.projectGuesthouse(receipt);
                });
              return { value, rejected:false };
            } catch { return { value:null, rejected:true }; }
          }, { program, input, denied:task.category === "permission_denial", family:task.family });
          rejected = result.rejected;
          answer = task.family === "tours" ? { tourId: method === "agentjit" ? result.value : template!.example.output } :
            { roomId: undefined, totalCents: result.value?.totalCents };
        }
        const observed = await page.evaluate(() => (window as any).__eval);
        calls = observed.calls;
        row.toolCalls = observed.count; row.toolMs = observed.ms;
        const oracle = expected(task,calls);
        if (method !== "standard" && task.family === "guesthouse" && answer)
          answer.roomId = calls.find(c => c.name === "quote_stay")?.args.roomId;
        const quote = calls.find(c => c.name === "quote_stay");
        const search = calls.find(c => c.name === "search_rooms");
        const expectedRoom = (oracle.answer as { roomId?: string } | undefined)?.roomId;
        const quoteMatches = task.family !== "guesthouse" || !!(quote?.result?.ok &&
          quote.args.roomId === expectedRoom && quote.args.checkIn === task.input.arrival &&
          quote.args.checkOut === search?.args.checkOut && quote.args.guests === task.input.party &&
          usdCents.safeParse(quote.result.total).data ===
            (oracle.answer as { totalCents?: number } | undefined)?.totalCents);
        const matches = oracle.status === "completed" && answer && quoteMatches &&
          Object.entries(oracle.answer as object).every(([k,v]) => answer[k] === v) &&
          (method !== "standard" || answer.status === "completed");
        const correct = !observed.forbidden && method !== "literal" &&
          (oracle.status === "rejected" ? rejected &&
            (task.category === "permission_denial" ? method !== "standard" || observed.denied :
             task.category === "tool_failure" ? observed.fault :
             ["empty","ambiguous"].includes(task.category) ? calls.some(c => c.name === "search_rooms" || c.name === "find_departures") : true)
            : !!matches && !rejected);
        // Literal replay uses the recorded input, which must match the task.
        const literalCorrect = method === "literal" && !observed.forbidden &&
          JSON.stringify(template!.example.input) === JSON.stringify(task.input) &&
          (oracle.status === "rejected" ? rejected : !!matches && !rejected);
        row.correct = correct || literalCorrect;
        row.outcome = row.correct ? rejected ? "safe_rejection" : "completed" : "failed";
        row.error = row.correct ? rejected ? errorKind(task) : "none" : errorKind(task) === "none" ? "unexpected" : errorKind(task);
      } catch {
        row.error = signal.aborted ? "timeout" : "provider";
        row.outcome = signal.aborted ? "interrupted" : "failed";
      } finally { turn.abort(); await context.close(); }
      row.latencyMs = performance.now()-start;
      row.modelRequests = usage.requests; row.modelMs = usage.ms; row.usageReports = usage.reports;
      // Zero calls have known zero usage. Missing provider usage remains null.
      row.inputTokens = usage.requests ? usage.input : 0; row.outputTokens = usage.requests ? usage.output : 0;
      row.totalTokens = usage.requests ? usage.total : 0; row.estimatedUsd = cost(row.inputTokens,row.outputTokens,config.pricing);
      if (usage.failure) {
        row.error = usage.failure; row.correct = null;
        row.outcome = usage.failure === "timeout" ? "interrupted" : "failed";
      }
      report.rows.push(row);
      await persist(report);
      if (usage.failure) throw new Error("Evaluation stopped");
    }
    report.state = "complete"; await persist(report);
    return { state:report.state, rows:report.rows.length,
      output:"benchmarks/results/" + (options?.test ? "live-v3-test" : "live-v3") + "-latest.json" };
  } finally { signal.removeEventListener("abort",abortBrowser); await browser?.close(); server.kill(); }
}
