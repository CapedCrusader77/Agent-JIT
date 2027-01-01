import { describe, expect, it } from "vitest";
import { comparisonArtifact, comparisonReport, summarizeComparison } from "../dashboard/benchmark-report";
import { compareSessions, diagnose, sessionMetrics } from "../dashboard/benchmark-sessions";
import { reference, type Entry } from "../dashboard/model";

describe("versioned benchmark reporting", () => {
  it("separates task completion from correct rejections", () => {
    const agent = comparisonReport.modes.find((m) => m.mode === "agentjit")!;
    expect(agent).toMatchObject({
      completed: 40,
      safe: 60,
      compilation: 10,
      failed: 0,
      na: 10,
      applicable: 110,
      correctnessRate: 100,
      runtime: 100,
      completionRate: 40,
    });
    const parameterized = comparisonReport.modes.find((m) => m.mode === "parameterized")!;
    expect(parameterized).toMatchObject({ completed: 9, safe: 50, failed: 41, na: 20, completionRate: 9 });
  });
  it("counts incorrect results as failures and rejects duplicate IDs", () => {
    const changed = structuredClone(comparisonArtifact);
    changed.rows[0]!.modes.agentjit.correct = false;
    expect(summarizeComparison(changed).modes.find((m) => m.mode === "agentjit")!.failed).toBe(1);
    expect(summarizeComparison(changed).modes.find((m) => m.mode === "agentjit")!.failureIds).toEqual([
      changed.rows[0]!.id,
    ]);
    changed.rows[0]!.id = changed.rows[1]!.id;
    expect(() => summarizeComparison(changed)).toThrow("Duplicate");
  });
});

describe("benchmark sessions", () => {
  const first = reference[0]!,
    second = reference[1]!;
  const empty = reference.find((row) => row.expected === "EMPTY")!;
  const mismatch: Entry = { ...first, correct: false };

  it("pairs repeated inputs once across reordered runs and keeps totals separate", () => {
    const input = first.input as { arrival: string; party: number; nights: number };
    const permuted = {
      ...mismatch,
      input: { party: input.party, nights: input.nights, arrival: input.arrival },
    };
    const result = compareSessions([first, second, first, first], [second, permuted, first, empty]);
    expect(result.matches).toMatchObject([
      { indexA: 0, indexB: 1, change: "Regressed" },
      { indexA: 1, indexB: 0, change: "Both passed" },
      { indexA: 2, indexB: 2, change: "Both passed" },
    ]);
    expect(result.onlyA).toBe(1);
    expect(result.onlyB).toBe(1);
    expect(result.all.b).toMatchObject({
      passed: 3,
      failed: 1,
      guarded: 1,
      passRate: 75,
      completionRate: 75,
    });
    expect(result.matched.b).toMatchObject({ passed: 2, failed: 1, guarded: 0, completionRate: 100 });
    expect(compareSessions([mismatch], [first]).matches[0]?.change).toBe("Recovered");
  });
  it("excludes other workflows, incomplete keys and new stay dates from paired statistics", () => {
    const result = compareSessions(
      [first],
      [
        second,
        { ...first, workflowId: "different" },
        { ...first, input: {} },
        { ...first, input: { ...(first.input as object), arrival: "2040-01-01" } },
        { ...first, input: { ...(first.input as object), party: 2 } },
        { ...first, input: { ...(first.input as object), nights: 9 } },
      ],
    );
    expect(result.matches).toEqual([]);
    expect(result.matched.a).toMatchObject({
      medianMs: null,
      p95Ms: null,
      passRate: null,
      completionRate: null,
    });
    expect(sessionMetrics([{ ...first, correct: undefined }])).toMatchObject({
      unchecked: 1,
      failed: 0,
      passRate: null,
    });
  });
  it("does not report regressions when the expected inventory or guard changes", () => {
    for (const expected of ["AMBIGUOUS", "EMPTY", { roomId: "lantern", totalCents: 1 }]) {
      expect(compareSessions([first], [{ ...mismatch, expected }]).matches[0]?.change).toBe(
        "Expectation changed",
      );
    }
    expect(compareSessions([first], [{ ...mismatch, expected: undefined }]).matches[0]?.change).toBe(
      "Unchecked",
    );
  });
  it("preserves recorded passes and pinpoints wrong or missing guards and runtime failures", () => {
    expect(diagnose(empty)).toMatchObject({
      expected: "blocked · EMPTY",
      observed: "blocked · EMPTY",
      issue: undefined,
    });
    expect(diagnose({ ...empty, correct: false, expected: "AMBIGUOUS" }).issue).toBe("Wrong guard");
    expect(diagnose({ ...mismatch, expected: "EMPTY" }).issue).toBe("Expected guard missing");
    expect(diagnose({ ...mismatch, report: empty.report }).issue).toBe("Unexpected guard");
    expect(
      diagnose({ ...mismatch, report: { ...first.report, status: "timeout", output: undefined } }).issue,
    ).toBe("Execution timed out");
    expect(
      diagnose({ ...mismatch, report: { ...first.report, status: "cancelled", output: undefined } }).issue,
    ).toBe("Execution cancelled");
    expect(diagnose({ ...mismatch, expected: undefined }).issue).toBe("Missing expectation");
  });
  it("exposes actual quote fields without regrading the recorded verdict", () => {
    expect(diagnose(first).issue).toBeUndefined();
    expect(diagnose(mismatch).issue).toBe("Quote check failed");
    expect(diagnose({ ...mismatch, expected: { roomId: "other", totalCents: 1 } }).issue).toBe("Wrong room");
    expect(diagnose({ ...mismatch, expected: { roomId: "lantern", totalCents: 1 } })).toMatchObject({
      issue: "Price mismatch",
      observed: "completed · lantern · 28,500 cents",
      last: { step: "return" },
    });
    expect(diagnose({ ...mismatch, report: { ...first.report, output: undefined } }).issue).toBe(
      "Missing quote",
    );
  });
});
