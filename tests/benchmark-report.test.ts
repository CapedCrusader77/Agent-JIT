import { describe, expect, it } from "vitest";
import { comparisonArtifact, comparisonReport, summarizeComparison } from "../dashboard/benchmark-report";

describe("versioned benchmark reporting", () => {
  it("separates task completion from correct rejections", () => {
    const agent = comparisonReport.modes.find(m => m.mode === "agentjit")!;
    expect(agent).toMatchObject({ completed: 40, safe: 60, compilation: 10, failed: 0, na: 10,
      applicable: 110, correctnessRate: 100, runtime: 100, completionRate: 40 });
    const parameterized = comparisonReport.modes.find(m => m.mode === "parameterized")!;
    expect(parameterized).toMatchObject({ completed: 9, safe: 50, failed: 41, na: 20, completionRate: 9 });
  });
  it("counts incorrect results as failures and rejects duplicate IDs", () => {
    const changed = structuredClone(comparisonArtifact);
    changed.rows[0]!.modes.agentjit.correct = false;
    expect(summarizeComparison(changed).modes.find(m => m.mode === "agentjit")!.failed).toBe(1);
    changed.rows[0]!.id = changed.rows[1]!.id;
    expect(() => summarizeComparison(changed)).toThrow("Duplicate");
  });
});
