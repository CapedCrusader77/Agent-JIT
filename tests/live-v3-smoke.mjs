import { build } from "esbuild";
import { mkdir, rm, readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";

process.env.AGENTJIT_GUESTHOUSE_ORIGIN = "http://127.0.0.1:18080";
process.env.AGENTJIT_TOURS_ORIGIN = "http://localhost:18081";
Object.assign(process.env, { AGENTJIT_PROVIDER_URL:"https://provider.example/v1", AGENTJIT_MODEL:"fixture-model",
  AGENTJIT_PROVIDER_KEY:"fixture-placeholder", AGENTJIT_MAX_TASKS:"2", AGENTJIT_LIVE_LIMIT:"20",
  AGENTJIT_INPUT_USD_PER_MILLION:"1", AGENTJIT_OUTPUT_USD_PER_MILLION:"1", AGENTJIT_MAX_USD:"10" });
const dir = resolve("node_modules/.cache/agentjit-eval");
await mkdir(dir,{recursive:true});
const outfile = join(dir,"smoke-"+process.pid+".mjs");
try {
  await build({ entryPoints:["benchmarks/live-runner.ts"], outfile, bundle:true, packages:"external", platform:"node", format:"esm", target:"node22" });
  const { evaluateLive } = await import(pathToFileURL(outfile).href);
  // Test-only provider. No network transport is used.
  const fetcher = async (_url, options) => {
    const body = JSON.parse(options.body);
    const user = body.messages.findLast(m => m.role === "user")?.content ?? "";
    const text = typeof user === "string" ? user : JSON.stringify(user);
    const guest = text.includes("cheapest free room");
    const last = body.messages.at(-1);
    let message;
    if (last?.role !== "tool") {
      const date = text.match(/\d{4}-\d\d-\d\d/)?.[0];
      const n = Number(text.match(/(\d+) (?:nights|guests|adults)/)?.[1] ?? 2);
      let args;
      if (guest) {
        const nights = Number(text.match(/(\d+) nights/)?.[1] ?? 2);
        const guests = Number(text.match(/(\d+) guests/)?.[1] ?? 1);
        const end = new Date(date+"T00:00:00Z"); end.setUTCDate(end.getUTCDate()+nights);
        args = { checkIn:date, checkOut:end.toISOString().slice(0,10), guests };
      } else args = { date, adults:n, children:0, under4s:0 };
      message = { tool_calls:[{ id:"call1", type:"function", function:{name:guest ? "website_search_rooms" : "website_find_departures", arguments:JSON.stringify(args)} }] };
    } else {
      const data = JSON.parse(last.content).result;
      if (guest && data?.freeRooms) {
        const price = r => Number(r.price.match(/\$([\d,]+\.\d{2})/)[1].replaceAll(",",""));
        const best = [...data.freeRooms].sort((a,b) => price(a)-price(b))[0];
        message = { tool_calls:[{id:"call2", type:"function", function:{name:"website_quote_stay", arguments:JSON.stringify({
          checkIn:data.checkIn, checkOut:data.checkOut, guests:data.guests, roomId:best.roomId
        })}}] };
      } else if (guest) message = {content:JSON.stringify({status:"completed",roomId:data.roomId,
        totalCents:Math.round(Number(data.total.replace(/[^\d.]/g,""))*100)})};
      else {
        const best = [...data.departures].filter(d=>!d.problem && d.price).sort((a,b)=>Number(a.price.total.replace(/[^\d.]/g,""))-Number(b.price.total.replace(/[^\d.]/g,"")))[0];
        message = {content:JSON.stringify({status:"completed",tourId:best.tourId})};
      }
    }
    return new Response(JSON.stringify({ choices:[{message,finish_reason:message.tool_calls?"tool_calls":"stop"}],
      usage:{prompt_tokens:10,completion_tokens:5,total_tokens:15} }),{status:200});
  };
  const result = await evaluateLive(["--execute"],new AbortController().signal,{fetcher,test:true});
  if (result.state !== "complete") throw new Error("Smoke evaluation incomplete");
  const report = JSON.parse(await readFile("benchmarks/results/live-v3-test-latest.json","utf8"));
  assert.equal(report.source,"test");
  for (const family of ["guesthouse","tours"]) for (const method of ["standard","agentjit"]) {
    const row = report.rows.find(r => r.family === family && r.method === method);
    assert.equal(row?.outcome,"completed");
    assert.equal(row?.modelRequests === 0, method === "agentjit");
  }
  console.log("Scripted smoke completed", result);
} finally { await rm(outfile,{force:true}); }
