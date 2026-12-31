import { z } from "zod";
import artifact from "../benchmarks/results/comparison-120-2026-12-30.json";

const outcome = z.object({
  status: z.enum(["passed", "failed", "safe_rejection", "compilation_rejected", "not_applicable"]),
  correct: z.boolean(),
});
const report = z.object({
  version: z.literal(1),
  generatedAt: z.string(),
  rows: z.array(z.object({
    id: z.string(), category: z.string(),
    modes: z.strictObject({ literal: outcome, parameterized: outcome, agentjit: outcome }),
  })).length(120),
});
export const modes = ["literal", "parameterized", "agentjit"] as const;
export const labels = { literal: "Literal replay", parameterized: "Parameterized replay", agentjit: "AgentJIT" };

export function summarizeComparison(raw: unknown) {
  const { rows, generatedAt } = report.parse(raw);
  if (new Set(rows.map(r => r.id)).size !== rows.length) throw new Error("Duplicate benchmark IDs");
  return {
    generatedAt,
    modes: modes.map(mode => {
      const failureIds: string[] = [];
      let completed = 0, safe = 0, compilation = 0, na = 0, runtime = 0;
      for (const row of rows) {
        const o = row.modes[mode];
        if (o.status === "not_applicable") { na++; continue; }
        const compileCase = row.category === "ambiguous_inference";
        if (!compileCase) runtime++;
        if (!o.correct || o.status === "failed") { failureIds.push(row.id); continue; }
        if (o.status === "passed" && !compileCase) completed++;
        else if (o.status === "safe_rejection" && !compileCase) safe++;
        else if (o.status === "compilation_rejected" && compileCase) compilation++;
        else failureIds.push(row.id);
      }
      const applicable = rows.length - na;
      const correct = completed + safe + compilation;
      return { mode, completed, safe, compilation, failed: failureIds.length, failureIds, na, runtime, applicable, correct,
        correctnessRate: applicable ? 100 * correct / applicable : null,
        completionRate: runtime ? 100 * completed / runtime : null };
    }),
  };
}
export const comparisonReport = summarizeComparison(artifact);
export const comparisonArtifact = artifact;
