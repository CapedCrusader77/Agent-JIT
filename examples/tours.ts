import { attachRecorder, exportTrace, type Engine, type Trace } from "../packages/trace-recorder";
import { guesthouse, tours } from "../packages/trace-recorder/schema";
import { schemaReport, type Grant } from "../packages/schema-compiler/report";

const siteModule = "/site.js";
const { AssistantMount } = await import(siteModule);
const engine: Engine | null = AssistantMount.engine;
const panel = document.createElement("p");
const label = document.createElement("label");
const enable = document.createElement("input");
enable.type = "checkbox";
label.append(enable, " Record AgentJIT traces in this tab (includes party and date)");
const save = document.createElement("button");
save.textContent = "Download last trace";
save.disabled = true;
const status = document.createElement("span");
status.setAttribute("role", "status");
panel.append(label, save, status);
document.querySelector("#assistant-status")?.after(panel);
let last: Trace | null = null;
let detach: (() => void) | undefined;
enable.onchange = () => {
  detach?.();
  last = null;
  save.disabled = true;
  status.textContent = "";
  if (!enable.checked || !engine) return;
  detach = attachRecorder(engine, trace => {
    last = trace;
    save.disabled = !trace;
    status.textContent = trace ? " Turn " + trace.status : " Incomplete trace discarded.";
    if (trace && parent !== window) parent.postMessage({ kind: "agentjit-trace", json: exportTrace(trace) }, guesthouse);
  });
  status.textContent = " Waiting for a new turn.";
};
save.onclick = () => {
  if (!last) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([exportTrace(last)], { type: "application/json" }));
  a.download = last.executionId + ".trace.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

// The only cross-origin operation is a reviewed, read-only program. Accept
// messages solely from the configured dashboard frame parent.
const active = new Map<string, AbortController>();
function confirmRead(tool: string, origin: string, signal: AbortSignal): Promise<boolean> {
  return new Promise(resolve => {
    if (signal.aborted) return resolve(false);
    const dialog = document.createElement("dialog");
    const title = document.createElement("h2");
    title.textContent = "Approve AgentJIT read";
    const description = document.createElement("p");
    description.textContent = tool + " on " + origin + ". This reads current departure data.";
    const allow = document.createElement("button");
    allow.textContent = "Allow read";
    const decline = document.createElement("button");
    decline.textContent = "Decline read";
    dialog.append(title, description, allow, decline);
    document.body.append(dialog);
    const finish = (approved: boolean) => {
      signal.removeEventListener("abort", abort);
      dialog.remove();
      resolve(approved);
    };
    const abort = () => finish(false);
    signal.addEventListener("abort", abort, { once: true });
    allow.onclick = () => finish(true);
    decline.onclick = abort;
    dialog.oncancel = e => { e.preventDefault(); abort(); };
    dialog.showModal();
  });
}
window.addEventListener("message", async event => {
  if (location.origin !== tours || parent === window || event.source !== parent || event.origin !== guesthouse) return;
  const data = event.data;
  if (!data || typeof data.id !== "string" || !/^[a-f0-9-]{36}$/.test(data.id)) return;
  if (data.kind === "agentjit-cancel-v2") { active.get(data.id)?.abort(); return; }
  if (data.kind !== "agentjit-run-v2" || active.has(data.id) || active.size) return;
  if (!Array.isArray(data.grants) || data.grants.length > 16 ||
      !data.grants.every((g: Grant) => g && typeof g.tool === "string" && typeof g.origin === "string")) return;
  const controller = new AbortController();
  active.set(data.id, controller);
  try {
    const report = await schemaReport(data.program, data.input, engine, data.grants, controller.signal,
      (tool, origin) => confirmRead(tool, origin, controller.signal));
    parent.postMessage({ kind: "agentjit-result-v2", id: data.id, report }, guesthouse);
  } finally { active.delete(data.id); }
});
if (parent !== window) parent.postMessage({ kind: "agentjit-tours-ready", ready: !!engine }, guesthouse);
