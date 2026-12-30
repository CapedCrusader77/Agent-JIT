import { attachRecorder, exportTrace, type Engine, type Trace } from "../packages/trace-recorder";
import { guesthouseReader } from "../packages/agentic-web-adapter";
import { executeWorkflow, type Options } from "../packages/runtime/session";
import { prepareForm } from "../packages/agentic-web-adapter/prepare";
import { offerHelp } from "../packages/agentic-web-adapter/fallback";
import { mountRunner } from "./runner";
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
    last = trace;
    save.disabled = !last;
    status.textContent = trace
      ? " Turn " + trace.status + " · " + trace.modelCallCount + " model attempts · " +
        trace.spans.filter(s => s.kind === "tool").length + " tool calls"
      : " Incomplete trace discarded.";
  });
};
save.onclick = () => {
  if (!last) return;
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([exportTrace(last)], { type: "application/json" }));
  link.download = last.executionId + ".trace.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};
