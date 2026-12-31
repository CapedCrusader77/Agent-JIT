import { compileProgram, EvidenceError, type Evidence, type Program } from "../packages/schema-compiler";
import { demoCatalog } from "../packages/schema-compiler/catalog";
import { addDays } from "../packages/workflow-ir";
import { pizzaExamples } from "../examples/pizza-training";
import harbor from "./data/tours.json";
import { pretty, recordings, today, type Recording } from "./model";
import { normalizeRecording } from "./normalize";

export type Family = "guesthouse" | "tours" | "pizza" | "traces";
export type Role = "Training" | "Holdout" | "Skip";
export type Sample = {
  id: string;
  source: string;
  role: Role;
  input: string;
  goal?: string;
  recording?: Recording;
  example?: Evidence;
};
export type Issue = {
  stage: string;
  message: string;
  hint: string;
  row?: number;
  field?: "role" | "input" | "goal";
  mismatch?: EvidenceError["mismatch"];
};
export type Build = {
  workflow: Program;
  ms: number;
  trainingCount: number;
  holdouts: Evidence[];
  input: unknown;
};

export function samplesFor(family: Family, records: Recording[]): Sample[] {
  if (family === "guesthouse" || family === "traces") {
    const set = family === "guesthouse" ? recordings : records;
    const holdoutId = recordings.at(-1)!.trace.executionId;
    return set.map((recording) => {
      const { trace, source } = recording;
      const tour = trace.spans.some(
        (span) => span.kind === "tool" && span.name === "website_find_departures",
      );
      return {
        id: trace.executionId,
        source,
        recording,
        role: source !== "Scripted test" ? "Skip" : trace.executionId === holdoutId ? "Holdout" : "Training",
        input: pretty(recording.input ?? {}),
        goal: tour ? (pretty(recording.output) ?? "") : undefined,
      };
    });
  }
  const rows: Evidence[] =
    family === "pizza"
      ? pizzaExamples()
      : harbor.map((row) => ({ ...row, status: row.status === "ok" ? "ok" : "error" }));
  return rows.map((example, i) => ({
    id: example.id,
    example,
    role: i < 4 ? "Training" : "Holdout",
    source: family === "pizza" ? "Synthetic menu" : "Local site read",
    input: pretty(example.input),
    goal: pretty(example.output),
  }));
}

function explain(message: string): string {
  if (/duplicate/.test(message))
    return "Skip the repeat or use a distinct recording. Keep the holdout separate from training.";
  if (/consent|Failed turns|did not return successfully/i.test(message))
    return "Skip this turn. Record a successful read-only turn and keep all consent decisions intact.";
  if (/Inconsistent call sequence/.test(message))
    return "Use one site and the same tool sequence for all selected examples. Skip unrelated turns.";
  if (/Predicted call differs/.test(message))
    return "Compare the original task input with the recorded arguments. Check dates, offsets and party size.";
  if (/output differs/.test(message))
    return "Check the observed goal against the receipt. If it is correct, add more varied training examples.";
  if (/binding/.test(message))
    return "Use examples that vary one input at a time. Check that each input maps to the observed arguments.";
  if (/Ambiguous|unsupported output/.test(message))
    return "Check the observed goals. Include cases where the cheapest item differs from the one with most capacity, and avoid tied winners.";
  if (/receipt|tool|origin/i.test(message))
    return "Use a supported read from its original site. Skip failed, unreviewed or mixed-origin calls.";
  return "Use the original input keys and types in every example. Remove extra fields or reset this set.";
}

export async function compileSamples(rows: Sample[]): Promise<{ build: Build } | { issues: Issue[] }> {
  const issues: Issue[] = [];
  const training: Evidence[] = [],
    holdouts: Evidence[] = [];
  const selected = rows.filter((r) => r.role !== "Skip");
  if (selected.filter((r) => r.role === "Training").length < 2)
    issues.push({
      stage: "Split",
      message: "At least two training examples are required.",
      hint: "Set two or more distinct examples to Training.",
    });
  if (!selected.some((r) => r.role === "Holdout"))
    issues.push({
      stage: "Split",
      message: "Missing holdout example.",
      hint: "Choose Holdout for a separate example to test the inferred workflow.",
    });
  rows.forEach((r, row) => {
    if (r.role === "Skip") return;
    let input: unknown, goal: unknown;
    try {
      input = JSON.parse(r.input);
      if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error();
    } catch {
      issues.push({
        stage: "Input",
        message: "Invalid task input JSON.",
        row,
        field: "input",
        hint: "Enter a JSON object with double-quoted keys. Check commas and closing braces.",
      });
      return;
    }
    if (r.goal !== undefined) {
      try {
        goal = JSON.parse(r.goal);
      } catch {
        issues.push({
          stage: "Goal",
          message: "Missing or invalid observed goal JSON.",
          row,
          field: "goal",
          hint: "Enter the observed value as JSON. Put a text ID inside double quotes.",
        });
        return;
      }
    }
    try {
      const evidence = r.recording
        ? normalizeRecording(r.recording, input, goal)
        : { ...r.example!, input, output: goal };
      (r.role === "Training" ? training : holdouts).push(evidence);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Invalid recording";
      issues.push({ row, field: "role", stage: "Receipt", message, hint: explain(message) });
    }
  });
  if (issues.length) return { issues };
  const start = performance.now();
  try {
    const workflow = await compileProgram(training, holdouts, demoCatalog);
    return {
      build: {
        workflow,
        ms: performance.now() - start,
        trainingCount: training.length,
        holdouts,
        input: holdouts[0]!.input,
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Compilation failed";
    const detail = error instanceof EvidenceError ? error : undefined;
    const row = detail && rows.findIndex((r) => r.role !== "Skip" && r.id === detail.evidenceId);
    const call = detail?.callIndex === undefined ? "" : " · Call " + (detail.callIndex + 1);
    return {
      issues: [
        {
          stage: (detail?.stage ?? "Inference") + call,
          row,
          field: /output/.test(message) ? "goal" : /sequence/.test(message) ? "role" : "input",
          message,
          hint: explain(message),
          mismatch: detail?.mismatch,
        },
      ],
    };
  }
}

// Example dates belong to the captured receipts. Only seed the runner with a
// future date, keeping the evidence checked by the compiler untouched.
export function runnerInput(family: Family, input: unknown) {
  if (family === "traces" || family === "pizza") return input;
  const dateField = family === "guesthouse" ? "arrival" : "date";
  if (!input || typeof input !== "object" || !Object.hasOwn(input, dateField)) return input;
  const day = today();
  const offset = family === "guesthouse" ? 80 : 7 + ((4 - new Date(day).getUTCDay() + 7) % 7);
  return { ...input, [dateField]: addDays(day, offset) };
}
