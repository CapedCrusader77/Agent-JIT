import { executeSchemaProgram } from "./browser";
import type { RunReport } from "../runtime/session";

export type Grant = { tool: string; origin: string };
// Grants are consumed in order and only for the exact reviewed call.
export async function schemaReport(program: unknown, input: unknown, engine: { trace: EventTarget } | null,
  grants: Grant[], signal?: AbortSignal, localPermit?: (tool: string, origin: string) => Promise<boolean>): Promise<RunReport> {
  const start = performance.now();
  const report: RunReport = {
    executionId: crypto.randomUUID(), durationMs: 0, modelCallCount: 0,
    status: "blocked", message: "Workflow did not run.", events: [],
  };
  const stop = new AbortController();
  const deadline = AbortSignal.timeout(90_000);
  const combined = AbortSignal.any([stop.signal, deadline, ...(signal ? [signal] : [])]);
  const log = (step: string, op: string, phase: string) =>
    report.events.push({ step, op, phase, atMs: performance.now() - start });
  const watch = (event: Event) => {
    const e = (event as CustomEvent).detail;
    if (e?.phase === "start" && e.kind === "model_call") {
      report.modelCallCount++;
      stop.abort();
    }
  };
  try {
    if (!engine) throw new Error("Native runtime unavailable");
    engine.trace.addEventListener("event", watch);
    let cursor = 0;
    const output = await executeSchemaProgram(program, input, engine, async (tool, origin) => {
      combined.throwIfAborted();
      const grant = grants[cursor++];
      const allowed = grant?.tool === tool && grant.origin === origin &&
        (!localPermit || await localPermit(tool, origin));
      combined.throwIfAborted();
      log(tool, "PERMISSION", allowed ? "allowed" : "declined");
      return allowed;
    }, combined);
    combined.throwIfAborted();
    report.schemaOutput = output;
    report.status = "completed";
    report.message = "Workflow completed using fresh native reads.";
  } catch (e) {
    report.status = signal?.aborted ? "cancelled" : deadline.aborted ? "timeout" : "blocked";
    report.message = e instanceof Error ? e.message : "Workflow rejected";
    report.guard = "SCHEMA_OR_POLICY";
    log("guard", "ASSERT", report.guard);
  } finally {
    engine?.trace.removeEventListener("event", watch);
    report.durationMs = performance.now() - start;
  }
  return report;
}
