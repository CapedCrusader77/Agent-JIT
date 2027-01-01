import { z } from "zod";

export const methods = ["standard", "literal", "parameterized", "agentjit"] as const;
export type Method = typeof methods[number];
const number = z.number().finite().nonnegative();
const count = z.int().nonnegative();
const nullable = number.nullable();
const identifier = z.string().regex(/^[A-Za-z0-9_.:/-]{1,120}$/);
export const rowSchema = z.strictObject({
  taskId: identifier, family: z.enum(["guesthouse", "tours"]), method: z.enum(methods),
  outcome: z.enum(["completed", "safe_rejection", "failed", "compilation_rejected", "not_applicable", "interrupted"]),
  correct: z.boolean().nullable(), error: z.enum(["none", "unsupported", "input", "permission", "tool", "ambiguous", "provider", "budget", "timeout", "unexpected"]),
  modelRequests: count, toolCalls: count, inputTokens: count.nullable(), outputTokens: count.nullable(),
  totalTokens: count.nullable(), latencyMs: number, modelMs: number, toolMs: number,
  estimatedUsd: nullable, usageReports: count,
});
export type LiveRow = z.infer<typeof rowSchema>;
export const pricingSchema = z.strictObject({ inputPerMillion: number, outputPerMillion: number });
export const liveReportSchema = z.strictObject({
  version: z.literal(1), datasetVersion: z.literal("live-matched/v1"), harnessVersion: z.literal("3.0"),
  source: z.enum(["live", "test"]), state: z.enum(["partial", "complete"]),
  startedAt: z.iso.datetime(), commit: z.string().regex(/^[a-f0-9]{7,40}$/).nullable(),
  providerOrigin: z.url().nullable(), model: identifier.nullable(),
  providerKind: z.enum(["https", "ollama"]).optional(),
  pricing: pricingSchema.nullable(),
  config: z.strictObject({ maxTasks: count, maxRequests: count, maxUsd: nullable, maxOutputTokens: count }),
  environment: z.strictObject({ node: identifier, platform: identifier }),
  overhead: z.array(z.strictObject({ family: z.enum(["guesthouse", "tours"]), compileMs: number,
    trainingMs: number, trainingToolCalls: count, trainingModelRequests: count })).max(2),
  rows: z.array(rowSchema).max(80),
}).superRefine((r, ctx) => {
  const keys = r.rows.map(x => x.taskId + ":" + x.method);
  if (new Set(keys).size !== keys.length) ctx.addIssue({ code: "custom", message: "Duplicate task/method" });
  if (r.providerOrigin) {
    try {
      const u = new URL(r.providerOrigin);
      if (u.origin !== r.providerOrigin || (r.providerKind === "ollama" ?
        r.providerOrigin !== "http://127.0.0.1:11434" : u.protocol !== "https:")) throw new Error();
    } catch { ctx.addIssue({ code: "custom", message: "Invalid provider origin" }); }
  }
  if (r.source === "live" && (!r.providerOrigin || !r.model || !r.pricing))
    ctx.addIssue({ code: "custom", message: "Live report requires provider and pricing" });
});
export type LiveReport = z.infer<typeof liveReportSchema>;

export function cost(input: number | null, output: number | null, p: z.infer<typeof pricingSchema> | null) {
  return input === null || output === null || !p ? null :
    (input * p.inputPerMillion + output * p.outputPerMillion) / 1e6;
}
function mean(values: number[]) { return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null; }
function wilson(success: number, n: number) {
  if (!n) return null;
  const z = 1.96, p = success / n, d = 1 + z*z/n;
  const center = (p + z*z/(2*n))/d;
  const half = z * Math.sqrt(p*(1-p)/n + z*z/(4*n*n))/d;
  return [Math.max(0, center-half), Math.min(1, center+half)];
}
export function summarize(report: LiveReport) {
  return methods.map(method => {
    const all = report.rows.filter(r => r.method === method);
    const applicable = all.filter(r => !["not_applicable", "interrupted"].includes(r.outcome));
    const n = applicable.length;
    const count = (o: LiveRow["outcome"]) => applicable.filter(r => r.outcome === o).length;
    const correct = applicable.filter(r => r.correct === true).length;
    const latency = applicable.map(r => r.latencyMs).sort((a,b) => a-b);
    const mid = latency.length ? (latency[Math.floor((n-1)/2)]! + latency[Math.floor(n/2)]!)/2 : null;
    const tokens = applicable.flatMap(r => r.totalTokens === null ? [] : [r.totalTokens]);
    const inputs = applicable.flatMap(r => r.inputTokens === null ? [] : [r.inputTokens]);
    const outputs = applicable.flatMap(r => r.outputTokens === null ? [] : [r.outputTokens]);
    const dollars = applicable.flatMap(r => r.estimatedUsd === null ? [] : [r.estimatedUsd]);
    const pairs = applicable.flatMap(r => {
      const base = report.rows.find(b => b.method === "standard" && b.taskId === r.taskId &&
        !["not_applicable", "interrupted"].includes(b.outcome));
      return base ? [{ row: r, base }] : [];
    });
    const tokenPairs = pairs.filter(p => p.row.totalTokens !== null && p.base.totalTokens !== null);
    const costPairs = pairs.filter(p => p.row.estimatedUsd !== null && p.base.estimatedUsd !== null);
    const ratio = (a: number, b: number) => b > 0 ? (b-a)/b : null;
    const tokenBase = tokenPairs.reduce((s,p) => s+p.base.totalTokens!, 0);
    const costBase = costPairs.reduce((s,p) => s+p.base.estimatedUsd!, 0);
    const avgSaving = costPairs.length ? (costBase - costPairs.reduce((s,p) => s+p.row.estimatedUsd!,0))/costPairs.length : null;
    // Compilation is local and has no model charge in this harness. Time
    // break-even includes measured compilation time and matched latency.
    const compileMs = report.overhead.reduce((s,h) => s+h.compileMs+h.trainingMs,0);
    const latencySaving = mean(pairs.map(p => p.base.latencyMs-p.row.latencyMs));
    return { method, applicable: n, notApplicable: count("not_applicable") + all.filter(r => r.outcome === "not_applicable").length,
      interrupted: all.filter(r => r.outcome === "interrupted").length,
      completed: count("completed"), safe: count("safe_rejection"), compilation: count("compilation_rejected"), failed: count("failed"),
      correctness: n ? correct/n : null, correctness95: wilson(correct,n), completion: n ? count("completed")/n : null,
      safeRate: n ? count("safe_rejection")/n : null, failureRate: n ? count("failed")/n : null,
      meanLatencyMs: mean(latency), medianLatencyMs: mid, p95LatencyMs: n >= 20 ? latency[Math.ceil(n*.95)-1] : null,
      meanModelRequests: mean(applicable.map(r => r.modelRequests)), meanToolCalls: mean(applicable.map(r => r.toolCalls)),
      meanModelMs: mean(applicable.map(r => r.modelMs)), meanToolMs: mean(applicable.map(r => r.toolMs)),
      meanInputTokens: mean(inputs), inputTokenSamples: inputs.length, meanOutputTokens: mean(outputs),
      outputTokenSamples: outputs.length, meanTokens: mean(tokens), tokenSamples: tokens.length,
      meanEstimatedUsd: mean(dollars), costSamples: dollars.length, matchedPairs: pairs.length,
      tokenPairs: tokenPairs.length, costPairs: costPairs.length,
      tokenSavings: ratio(tokenPairs.reduce((s,p) => s+p.row.totalTokens!,0), tokenBase),
      costSavings: ratio(costPairs.reduce((s,p) => s+p.row.estimatedUsd!,0), costBase),
      latencyChangeMs: latencySaving === null ? null : -latencySaving,
      timeBreakEven: method === "agentjit" && latencySaving !== null && latencySaving > 0 ? Math.ceil(compileMs/latencySaving) : null,
      costBreakEven: method === "agentjit" && avgSaving !== null && avgSaving > 0 && report.overhead.every(h => h.trainingModelRequests === 0) ? 0 : null };
  });
}
export function markdown(report: LiveReport) {
  const pct = (v: number | null) => v === null ? "—" : (v*100).toFixed(1) + "%";
  const val = (v: number | null) => v === null ? "—" : v.toFixed(2);
  return `# AgentJIT evaluation\n\nSource: ${report.source} · ${report.state} · ${report.startedAt}\n\n| Method | Applicable | Completion | Correctness | Mean ms | Mean tokens | Mean estimated USD |\n| --- | ---: | ---: | ---: | ---: | ---: | ---: |\n` +
    summarize(report).map(s => `| ${s.method} | ${s.applicable} | ${pct(s.completion)} | ${pct(s.correctness)} | ${val(s.meanLatencyMs)} | ${val(s.meanTokens)} | ${s.meanEstimatedUsd === null ? "—" : s.meanEstimatedUsd.toFixed(6)} |`).join("\n") +
    "\n\n## Outcomes and matched savings\n\n| Method | Safe | Failed | Compile rejected | N/A | Token pairs | Token savings | Cost savings | Time break-even |\n| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |\n" +
    summarize(report).map(s => `| ${s.method} | ${s.safe} | ${s.failed} | ${s.compilation} | ${s.notApplicable} | ${s.tokenPairs} | ${pct(s.tokenSavings)} | ${pct(s.costSavings)} | ${val(s.timeBreakEven)} |`).join("\n") +
    "\n\nMissing measurements are omitted from means. Comparisons use matched task IDs. P95 requires 20 samples. Wilson 95% intervals and further measurements are in the summary JSON. Costs are estimates.\n";
}
