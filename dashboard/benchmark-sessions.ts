import { z } from "zod";
import { stats, type Entry } from "./model";

export type Session = {
  id: number;
  title: string;
  startedAt: number;
  planned: number;
  state: "running" | "complete" | "stopped" | "interrupted";
  rows: Entry[];
  traceId?: string;
  interruptedInput?: unknown;
};

const stay = z.strictObject({ arrival: z.iso.date(), nights: z.int().positive(), party: z.int().positive() });
const expectation = z.union([
  z.enum(["EMPTY", "AMBIGUOUS"]),
  z.strictObject({ roomId: z.string(), totalCents: z.int() }),
]);

export function stayLabel(input: unknown) {
  const value = stay.safeParse(input).data;
  if (!value) return "Unknown stay";
  return [
    value.arrival,
    value.nights + (value.nights === 1 ? " night" : " nights"),
    value.party + (value.party === 1 ? " guest" : " guests"),
  ].join(" · ");
}

export function quoteLabel(roomId: string, cents: number) {
  return roomId + " · " + cents.toLocaleString("en-US") + " cents";
}

// Explain the recorded verdict. Never re-score historical data using today's inventory or origin.
export function diagnose(row: Entry) {
  const { report, correct } = row;
  const { output, status, guard } = report;
  const expected = expectation.safeParse(row.expected).data;
  const quote =
    output && "roomId" in output.args && output.result.ok && "totalCents" in output.result
      ? { roomId: output.args.roomId, totalCents: output.result.totalCents }
      : undefined;
  const expectedLabel = !expected
    ? "Not recorded"
    : typeof expected === "string"
      ? "blocked · " + expected
      : quoteLabel(expected.roomId, expected.totalCents);
  const observed = [
    status,
    guard,
    quote
      ? quoteLabel(quote.roomId, quote.totalCents)
      : status === "completed"
        ? "no successful quote"
        : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
  const last = report.events.findLast((event) => event.step !== "guard");
  function explain() {
    if (correct !== false) return;
    if (status === "timeout" || status === "cancelled")
      return [
        status === "timeout" ? "Execution timed out" : "Execution cancelled",
        "Check the last recorded step and site availability before retrying.",
      ];
    if (!expected)
      return ["Missing expectation", "Inspect the raw report for a missing or unsupported inventory result."];
    if (typeof expected === "string")
      return [
        status === "blocked" ? "Wrong guard" : "Expected guard missing",
        "Verify availability and ties in the search results. Only a block with the expected guard passes.",
      ];
    if (status !== "completed")
      return [
        guard ? "Unexpected guard" : "Quote incomplete",
        "Review the runtime message and the last step. Check that the site can still return a valid quote.",
      ];
    if (!quote)
      return [
        "Missing quote",
        "Inspect the output action and the quote response for a room ID and totalCents.",
      ];
    if (quote.roomId !== expected.roomId)
      return ["Wrong room", "Check room eligibility and price ordering against the inventory for this stay."];
    if (quote.totalCents !== expected.totalCents)
      return [
        "Price mismatch",
        "Check the stay dates and the quoted total against the reservation book. Prices may have changed between reads.",
      ];
    return [
      "Quote check failed",
      "Review the action, origin and raw runtime report. Matching room and price alone are insufficient.",
    ];
  }
  const [issue, hint] = explain() ?? [];
  return { expected: expectedLabel, observed, issue, hint, last };
}

export function sessionMetrics(rows: Entry[]) {
  const { n, completed, guarded, calls, median, p95 } = stats(rows);
  const passed = rows.filter((r) => r.correct === true).length;
  const failed = rows.filter((r) => r.correct === false).length;
  const checked = passed + failed;
  return {
    executions: n,
    passed,
    failed,
    unchecked: n - checked,
    passRate: checked ? (100 * passed) / checked : null,
    completed,
    guarded,
    completionRate: n ? (100 * completed) / n : null,
    medianMs: n ? median : null,
    p95Ms: n ? p95 : null,
    totalMs: n ? rows.reduce((sum, r) => sum + r.report.durationMs, 0) : null,
    calls,
    callsPerRun: n ? calls / n : null,
  };
}

function inputKey(row: Entry) {
  const value = stay.safeParse(row.input).data;
  return value && JSON.stringify([row.workflowId, value.arrival, value.nights, value.party]);
}

function change(a: Entry, b: Entry) {
  const before = expectation.safeParse(a.expected).data;
  const after = expectation.safeParse(b.expected).data;
  if (!before || !after || a.correct === undefined || b.correct === undefined) return "Unchecked";
  if (JSON.stringify(before) !== JSON.stringify(after)) return "Expectation changed";
  if (a.correct !== b.correct) return a.correct ? "Regressed" : "Recovered";
  return a.correct ? "Both passed" : "Both failed";
}

// Consume each occurrence once, even when a suite repeats a stay or changes order.
export function compareSessions(a: Entry[], b: Entry[]) {
  const remaining = new Map<string, number[]>();
  b.forEach((row, index) => {
    const key = inputKey(row);
    if (!key) return;
    const indices = remaining.get(key) ?? [];
    indices.push(index);
    remaining.set(key, indices);
  });
  const matches = a.flatMap((row, indexA) => {
    const key = inputKey(row);
    const indexB = key ? remaining.get(key)?.shift() : undefined;
    if (indexB === undefined) return [];
    const other = b[indexB]!;
    return [
      {
        indexA,
        indexB,
        change: change(row, other),
        deltaMs: other.report.durationMs - row.report.durationMs,
      },
    ];
  });
  return {
    matches,
    onlyA: a.length - matches.length,
    onlyB: b.length - matches.length,
    all: { a: sessionMetrics(a), b: sessionMetrics(b) },
    matched: {
      a: sessionMetrics(matches.map((m) => a[m.indexA]!)),
      b: sessionMetrics(matches.map((m) => b[m.indexB]!)),
    },
  };
}
