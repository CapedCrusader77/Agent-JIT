import { quoteRef, type Quote, type Search } from "../trace-recorder/schema";
import { resolveArgs, workflowSchema } from "../workflow-ir";
import { GuardError, runWorkflow, type Read, type Reader } from "./index";

export type Options = { signal?: AbortSignal; timeoutMs?: number; prepareForm?: boolean; offerFallback?: boolean };
type Review = "declined" | "filled" | "refused" | "unknown";
export type Help = { status: "declined" } | { status: "unavailable" } | { status: "advice"; text: string };
export interface Host {
  trace: EventTarget;
  reader(signal: AbortSignal): Reader;
  prepare(quote: Quote, signal: AbortSignal): Promise<Review>;
  help(args: Search["args"], reason: string, signal: AbortSignal): Promise<Help>;
}
export type RunReport = {
  executionId: string; durationMs: number; modelCallCount: number;
  status: "completed" | "blocked" | "declined" | "cancelled" | "timeout" | "unknown" | "advice";
  message: string; guard?: string; output?: Read; schemaOutput?: unknown; advice?: string;
  events: { step: string; op: string; phase: string; atMs: number }[];
};

const busy = new WeakSet<EventTarget>();

// This boundary handles human decisions and deadlines. The compiler uses only
// the pure read interpreter, with neither a write nor a fallback capability.
export async function executeWorkflow(program: unknown, input: unknown, host: Host,
  { signal, timeoutMs = 90_000, prepareForm, offerFallback }: Options = {}): Promise<RunReport> {
  const start = performance.now();
  const report: RunReport = {
    executionId: crypto.randomUUID(), durationMs: 0, events: [], modelCallCount: 0,
    status: "blocked", message: "Workflow did not run.",
  };
  function finish(status: RunReport["status"], message: string): RunReport {
    return { ...report, events: [...report.events], durationMs: performance.now() - start, status, message };
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 180_000)
    return finish("blocked", "Invalid execution deadline.");
  if (busy.has(host.trace)) return finish("blocked", "Another workflow is still active on this site.");
  const deadline = AbortSignal.timeout(timeoutMs);
  const stop = signal ? AbortSignal.any([signal, deadline]) : deadline;
  const log = (step: string, op: string, phase: string) => {
    stop.throwIfAborted();
    report.events.push({ step, op, phase, atMs: performance.now() - start });
  };
  const count = (event: Event) => {
    const span = (event as CustomEvent).detail;
    if (span?.phase === "start" && span.kind === "model_call") report.modelCallCount++;
  };
  let phase = "input";
  async function run(): Promise<RunReport> {
    stop.throwIfAborted();
    const workflow = workflowSchema.parse(program);
    const args = resolveArgs(workflow.steps[0].args, input);
    if (prepareForm && workflow.steps.length !== 5)
      return finish("blocked", "Form review requires a fresh quote.");
    phase = "read";
    let receipt: Read;
    try {
      receipt = await runWorkflow(workflow, input, host.reader(stop), e => {
        if (report.modelCallCount) throw new GuardError("POLICY", "Unexpected model activity during a read.");
        log(e.step, e.op, e.phase);
      });
    } catch (error) {
      stop.throwIfAborted();
      const reason = error instanceof GuardError ? error : new GuardError("READ_FAILED", "Read or result validation failed.");
      report.guard = reason.code;
      log("guard", "ASSERT", reason.code);
      const eligible = ["EMPTY", "AMBIGUOUS", "PRICE_CHANGED", "SCHEMA"].includes(reason.code);
      if (!eligible || !offerFallback || report.modelCallCount) return finish("blocked", reason.message);
      phase = "help";
      log("model", "REQUEST_CONSENT", "check");
      const help = await host.help(args, reason.message, stop);
      log("model", "REQUEST_CONSENT", help.status);
      if (help.status === "declined") return finish("declined", reason.message + " Model help declined.");
      if (help.status === "unavailable") return finish("blocked", reason.message + " No model available.");
      if (report.modelCallCount !== 1) return finish("blocked", "Could not verify a single model request.");
      report.advice = help.text;
      return finish("advice", reason.message + " Agent advice only. Nothing was submitted.");
    }
    report.output = receipt;
    if (prepareForm && receipt.action === quoteRef) {
      phase = "form";
      log("form", "REQUEST_CONSENT", "review");
      const result = await host.prepare(receipt, stop);
      log("form", "REQUEST_CONSENT", result);
      if (result === "declined") return finish("declined", "Form change declined.");
      if (result === "unknown") return finish("unknown", "Check the form before retrying. The result is unknown.");
      if (result === "refused") return finish("blocked", "Form unavailable or review no longer valid.");
      return finish("completed", "Booking form filled. No reservation made.");
    }
    return finish("completed", "Fresh guesthouse result.");
  }

  busy.add(host.trace);
  host.trace.addEventListener("event", count);
  let abort!: () => void;
  try {
    const stopped = new Promise<never>((_, reject) => {
      abort = () => reject(stop.reason);
      stop.addEventListener("abort", abort, { once: true });
    });
    // A native action may finish after our deadline. Release the lock only
    // when the underlying run settles. Late replies cannot start another step.
    const pending = run().finally(() => busy.delete(host.trace));
    return await Promise.race([pending, stopped]);
  } catch {
    if (phase === "form") return finish("unknown", "Form outcome uncertain. Inspect the page before retrying.");
    if (stop.aborted) return deadline.aborted
      ? finish("timeout", "Execution deadline exceeded.") : finish("cancelled", "Workflow cancelled.");
    return finish("blocked", phase === "input" ? "Invalid program or task input." : "Model help failed. No action was retried.");
  } finally {
    stop.removeEventListener("abort", abort);
    host.trace.removeEventListener("event", count);
  }
}
