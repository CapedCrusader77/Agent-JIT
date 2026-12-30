import type { RunReport } from "../packages/runtime/session";

type Execute = (workflow: unknown, input: unknown, options: {
  signal: AbortSignal;
  offerFallback: boolean;
  prepareForm: boolean;
}) => Promise<RunReport>;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, id: string, text = "") {
  const node = document.createElement(tag);
  node.id = id;
  node.textContent = text;
  return node;
}

export function mountRunner(after: HTMLElement, execute: Execute) {
  const panel = element("details", "agentjit-runner");
  const summary = element("summary", "jit-summary", "AgentJIT workflow runner");
  summary.style.cssText = "cursor:pointer;font-weight:700";
  panel.style.cssText = "padding:1rem;border:1px solid var(--line-strong);border-radius:12px;margin:1rem 0";
  panel.append(summary, element("p", "jit-help",
    "Load examples/lowest-price.workflow.json or paste a workflow. Review the dates before running. Model help and form changes require separate approval."));

  function label(control: HTMLElement, text: string) {
    const caption = document.createElement("label");
    caption.htmlFor = control.id;
    caption.textContent = text;
    panel.append(caption, control);
  }
  function editor(id: string, text: string) {
    const field = element("textarea", id);
    field.rows = 5;
    field.maxLength = 8192;
    field.spellcheck = false;
    field.autocomplete = "off";
    field.style.fontFamily = "monospace";
    label(field, text);
    return field;
  }
  function option(id: string, text: string) {
    const box = element("input", id);
    box.type = "checkbox";
    box.autocomplete = "off";
    const caption = document.createElement("label");
    caption.className = "check";
    caption.append(box, text);
    panel.append(caption);
    return box;
  }
  const file = element("input", "jit-file");
  file.type = "file";
  file.accept = ".json,application/json";
  label(file, "Workflow file");
  const workflow = editor("jit-workflow", "Workflow JSON");
  const input = editor("jit-input", "Input JSON");
  const arrival = new Date(Date.now() + 80 * 86400000).toISOString().slice(0, 10);
  input.value = JSON.stringify({ arrival, nights: 3, party: 2 }, null, 2);
  const help = option("jit-fallback", "Offer model help if blocked");
  const form = option("jit-form", "Review filling the booking form");
  const run = element("button", "jit-run", "Run workflow");
  const cancel = element("button", "jit-cancel", "Cancel run");
  run.type = cancel.type = "button";
  cancel.disabled = true;
  const status = element("p", "jit-status");
  status.setAttribute("role", "status");
  const report = element("pre", "jit-report");
  report.style.cssText = "white-space:pre-wrap;overflow-wrap:anywhere;max-height:22rem;overflow:auto";
  report.tabIndex = 0;
  report.setAttribute("aria-label", "Execution report");
  panel.append(run, " ", cancel, status, report);
  after.after(panel);

  file.onchange = async () => {
    const selected = file.files?.[0];
    if (!selected) return;
    workflow.value = report.textContent = "";
    file.disabled = workflow.disabled = run.disabled = true;
    try {
      if (selected.size > 8192) {
        status.textContent = "Choose a workflow file up to 8 KiB.";
        return;
      }
      workflow.value = await selected.text();
      status.textContent = "Workflow loaded for review.";
    } catch {
      status.textContent = "Could not read the selected file.";
    } finally {
      file.disabled = workflow.disabled = run.disabled = false;
    }
  };

  run.onclick = async () => {
    report.textContent = "";
    let program: unknown, values: unknown;
    try {
      program = JSON.parse(workflow.value);
      values = JSON.parse(input.value);
    } catch {
      status.textContent = "Enter valid JSON in both fields. Nothing ran.";
      return;
    }
    const controller = new AbortController();
    const controls = [run, workflow, input, file, help, form];
    for (const control of controls) control.disabled = true;
    cancel.disabled = false;
    cancel.onclick = () => {
      cancel.disabled = true;
      status.textContent = "Cancelling…";
      controller.abort();
    };
    status.textContent = "Running workflow…";
    try {
      const result = await execute(program, values, {
        signal: controller.signal, offerFallback: help.checked, prepareForm: form.checked,
      });
      const calls = result.modelCallCount === 1 ? "1 model call" : result.modelCallCount + " model calls";
      status.textContent = `${result.status} · ${calls} · ${result.message}`;
      report.textContent = JSON.stringify(result, null, 2);
    } catch {
      status.textContent = controller.signal.aborted ? "Run cancelled." : "No report returned. Check the site before retrying.";
    } finally {
      cancel.onclick = null;
      cancel.disabled = true;
      for (const control of controls) control.disabled = false;
    }
  };
}
