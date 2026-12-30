import type { Engine } from "../packages/trace-recorder";
import { guesthouse, pizza } from "../packages/trace-recorder/schema";
import { schemaReport, type Grant } from "../packages/schema-compiler/report";

const siteModule = "/site.js";
const { AssistantMount } = await import(siteModule);
const engine: Engine | null = AssistantMount.engine;
const active = new Map<string, AbortController>();

function confirmRead(tool: string, origin: string, signal: AbortSignal): Promise<boolean> {
  return new Promise(resolve => {
    if (signal.aborted) return resolve(false);
    const dialog = document.createElement("dialog");
    const title = document.createElement("h2");
    title.textContent = "Approve AgentJIT read";
    const description = document.createElement("p");
    description.textContent = tool + " on " + origin + ". This reads the current pizza menu.";
    const allow = document.createElement("button");
    allow.textContent = "Allow read";
    const decline = document.createElement("button");
    decline.textContent = "Decline read";
    dialog.append(title, description, allow, decline);
    document.body.append(dialog);
    const finish = (approved: boolean) => {
      signal.removeEventListener("abort", abort);
      if (dialog.open) dialog.close();
      dialog.remove();
      resolve(approved);
    };
    const abort = () => finish(false);
    signal.addEventListener("abort", abort, { once: true });
    allow.onclick = () => finish(true);
    decline.onclick = abort;
    dialog.oncancel = event => { event.preventDefault(); abort(); };
    dialog.showModal();
  });
}

window.addEventListener("message", async event => {
  if (location.origin !== pizza || parent === window || event.source !== parent || event.origin !== guesthouse) return;
  const data = event.data;
  if (!data || typeof data.id !== "string" || !/^[a-f0-9-]{36}$/.test(data.id)) return;
  if (data.kind === "agentjit-cancel-v2") { active.get(data.id)?.abort(); return; }
  if (data.kind !== "agentjit-run-v2" || active.has(data.id) || active.size) return;
  if (!Array.isArray(data.grants) || data.grants.length > 16 ||
      !data.grants.every((grant: Grant) => grant && typeof grant.tool === "string" && typeof grant.origin === "string")) return;
  const controller = new AbortController();
  active.set(data.id, controller);
  try {
    const report = await schemaReport(data.program, data.input, engine, data.grants, controller.signal,
      (tool, origin) => confirmRead(tool, origin, controller.signal));
    parent.postMessage({ kind: "agentjit-result-v2", id: data.id, report }, guesthouse);
  } finally {
    active.delete(data.id);
  }
});

if (parent !== window) parent.postMessage({ kind: "agentjit-pizza-ready", ready: !!engine }, guesthouse);
