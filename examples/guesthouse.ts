import { attachRecorder, exportTrace, type Engine, type Trace } from "../packages/trace-recorder";
import { guesthouseReader } from "../packages/agentic-web-adapter";
import { executeWorkflow, type Options } from "../packages/runtime/session";
import { prepareForm } from "../packages/agentic-web-adapter/prepare";
import { offerHelp } from "../packages/agentic-web-adapter/fallback";
import { mountRunner } from "./runner";
import { resolveArgs, workflowSchema, type Workflow } from "../packages/workflow-ir";
import { quoteRef } from "../packages/trace-recorder/schema";
import { schemaReport, type Grant } from "../packages/schema-compiler/report";
export { compileWorkflow } from "../packages/compiler";
export { importWorkflow, exportWorkflow } from "../packages/workflow-ir";
export { importTrace } from "../packages/trace-recorder";

// Reuse the site's own completed top-level await, including its review dialogs.
const siteModule = "/site.js";
const { AssistantMount } = await import(siteModule);
const engine: Engine | null = AssistantMount.engine;

// Explicit module API. Loading a trace or compiling it never calls the site.
export function executeGuesthouse(workflow: unknown, input: unknown, options?: Options) {
  if (!engine) throw new Error("Guesthouse unavailable");
  return executeWorkflow(workflow, input, {
    trace: engine.trace,
    reader: signal => guesthouseReader(engine, signal),
    prepare: (quote, signal) => prepareForm(engine, quote, signal),
    help: (args, reason, signal) => offerHelp(engine, args, reason, signal),
  }, options);
}

export async function runGuesthouse(workflow: unknown, input: unknown) {
  const report = await executeGuesthouse(workflow, input);
  if (report.status !== "completed" || !report.output) throw new Error(report.message);
  return report.output;
}

const panel = document.createElement("p");
const enable = document.createElement("input");
enable.type = "checkbox";
const label = document.createElement("label");
label.append(enable, " Record AgentJIT traces in this tab (includes search dates and guest count) ");
const save = document.createElement("button");
save.type = "button";
save.textContent = "Download last trace";
save.disabled = true;
const status = document.createElement("span");
status.setAttribute("role", "status");
panel.append(label, save, status);
document.querySelector("#assistant-status")?.after(panel);
mountRunner(panel, executeGuesthouse);

let last: Trace | null = null;
let detach: (() => void) | undefined;
enable.onchange = () => {
  detach?.();
  last = null;
  save.disabled = true;
  status.textContent = "";
  if (!enable.checked) return;
  if (!engine) {
    status.textContent = " Assistant unavailable.";
    enable.checked = false;
    return;
  }
  status.textContent = " Waiting for a new turn.";
  detach = attachRecorder(engine, trace => {
    if (trace && parent !== window) parent.postMessage({ kind: "agentjit-trace", json: exportTrace(trace) }, location.origin);
    last = trace;
    save.disabled = !last;
    status.textContent = trace
      ? " Turn " + trace.status + " · " + trace.modelCallCount + " model attempts · " +
        trace.spans.filter(s => s.kind === "tool").length + " tool calls"
      : " Incomplete trace discarded.";
  });
};

// The same-origin console uses the page's mounted engine and native dialogs.
// Parse task data here so the strict interpreter sees this realm's JSON objects.
async function measure(json: string, input: string, signal?: AbortSignal) {
  const workflow = workflowSchema.parse(JSON.parse(json));
  const values = JSON.parse(input);
  const args = resolveArgs(workflow.steps[0].args, values);
  const moduleUrl = "/js/app.js";
  const { App } = await import(moduleUrl);
  const at = Date.now();
  const report = await executeGuesthouse(workflow, values, { signal });
  // Independently rank the site's underlying inventory, outside the timer.
  type Match = { room: { id: string; maxGuests: number }; quote: { total: number } };
  const matches: Match[] = App.page.book.search(args.checkIn, args.checkOut, args.guests).rooms ?? [];
  const selection = workflow.steps[1];
  const value = (m: Match) => selection.op !== "RETURN" && selection.by === "sleeps" ? m.room.maxGuests : m.quote.total;
  matches.sort((a,b) => (selection.op === "ARG_MAX" ? -1 : 1) * (value(a) - value(b)));
  const best = matches[0];
  const expected = !best ? "EMPTY" : matches[1] && value(matches[1]) === value(best) ? "AMBIGUOUS" :
    { roomId: best.room.id, totalCents: best.quote.total };
  const out = report.output;
  const correct = typeof expected === "string" ? report.status === "blocked" && report.guard === expected :
    report.status === "completed" && out?.action === quoteRef && out.result.ok &&
    out.args.roomId === expected.roomId && out.result.totalCents === expected.totalCents;
  return { at, report, expected, correct: !!correct };
}

export const bridge = {
  ready: !!engine,
  measure,
  run: (workflow: Workflow, input: unknown, options: Options) =>
    executeGuesthouse(JSON.parse(JSON.stringify(workflow)), JSON.parse(JSON.stringify(input)), options),
  runSchema: (workflow: unknown, input: unknown, grants: Grant[], signal?: AbortSignal) =>
    schemaReport(JSON.parse(JSON.stringify(workflow)), JSON.parse(JSON.stringify(input)), engine, grants, signal),
};
if (parent !== window) {
  Object.assign(window, { agentjitHost: bridge });
  parent.postMessage({kind:"agentjit-ready"}, location.origin);
}
save.onclick = () => {
  if (!last) return;
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([exportTrace(last)], { type: "application/json" }));
  link.download = last.executionId + ".trace.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};
