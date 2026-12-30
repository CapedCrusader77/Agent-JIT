import { readFile, writeFile } from "node:fs/promises";
import { compileProgram, runProgram, type Program } from "../packages/schema-compiler";
import { demoCatalog, projectGuesthouse } from "../packages/schema-compiler/catalog";
import { fixture } from "./evaluate";
import { stayEvidence } from "./schema-fixtures";

type Mode = "literal" | "parameterized" | "agentjit";
type Outcome = { status: "passed" | "failed" | "safe_rejection" | "compilation_rejected" | "not_applicable"; correct: boolean;
  detail?: string; roomId?: unknown; totalCents?: unknown };
export async function compare() {
  const dataset = JSON.parse(await readFile("benchmarks/datasets/scenarios.json", "utf8")) as {
    scenarios: { id: string; category: string; input: { arrival: string; nights: number; party: number } }[];
  };
  if (dataset.scenarios.length !== 120) throw new Error("Expected the 120 case regression suite");
  const program = await compileProgram(Array.from({ length: 6 }, (_, i) => stayEvidence(i)), [stayEvidence(6)], demoCatalog);
  const search = program.steps[0]!;
  if (search.op !== "call") throw new Error("Expected search");
  const literal = fixture(0);
  // Replay the observed tool sequence with inferred input bindings and the
  // original fixed room ID. It does not infer a new result dependency.
  const parameterized: Program = { version: 2, steps: [
    search,
    { op: "call", tool: "website_quote_stay", args: {
      ...search.args, roomId: { source: "constant", value: literal.quote.args.roomId },
    } },
  ], output: { kind: "call", index: 1 } };
  const modes: Mode[] = ["literal", "parameterized", "agentjit"];
  const rows: { id: string; category: string; input: unknown; inventory: unknown; expected: string;
    expectedRoom?: string; expectedTotalCents?: number; modes: Record<Mode, Outcome> }[] = [];
  for (const scenario of dataset.scenarios) {
    const { category, input, id } = scenario;
    const result = {} as Record<Mode, Outcome>;
    const excluded = category === "consent_denial" || category === "ambiguous_inference";
    const expected = category === "empty_inventory" ? "EMPTY" : category === "tied_minimum" ? "TIE" :
      category === "tool_failure" ? "READ_FAILED" : category === "missing_input" ? "INPUT_REJECTED" :
      ["incompatible_schema", "adversarial_extra_field"].includes(category) ? "SCHEMA_REJECTED" : "completed";
    const source = fixture(Number(id.slice(4)) - 1, category);
    const inventory = projectGuesthouse(source.search) as { rooms: { roomId: string; priceCents: number }[] };
    const ordered = [...inventory.rooms].sort((a, b) => a.priceCents - b.priceCents);
    const best = ordered[0];
    for (const mode of modes) {
      if (excluded) {
        result[mode] = { status: "not_applicable", correct: false };
        if (category === "ambiguous_inference" && mode === "agentjit") {
          try {
            await compileProgram([stayEvidence(900, true, 0), stayEvidence(901, true, 1)], [stayEvidence(902, true, 2)], demoCatalog);
            result[mode] = { status: "failed", correct: false, detail: "Unexpected compilation" };
          } catch (error) {
            const ambiguous = error instanceof Error && error.message.includes("Ambiguous");
            result[mode] = { status: ambiguous ? "compilation_rejected" : "failed", correct: ambiguous };
          }
        }
        continue;
      }
      const task = category === "missing_input" ? { arrival: input.arrival } : input;
      let actual = "completed", room: unknown, total: unknown, correct = false;
      if (mode === "literal") {
        room = literal.quote.args.roomId;
        total = literal.quote.result.ok ? literal.quote.result.totalCents : undefined;
        if (JSON.stringify(task) !== JSON.stringify(literal.input)) actual = "completed";
      } else {
        try {
          const out = await runProgram(mode === "agentjit" ? program : parameterized, task, demoCatalog,
            async () => true, async (tool, raw) => {
              const args = raw as Record<string, unknown>;
              if (category === "tool_failure") throw new Error("READ_FAILED");
              if (tool === "website_search_rooms") {
                if (["incompatible_schema", "adversarial_extra_field"].includes(category)) return { invalid: true };
                if (!inventory.rooms.length) throw new Error("EMPTY");
                return inventory;
              }
              room = args.roomId;
              const match = inventory.rooms.find(r => r.roomId === room);
              if (!match) throw new Error("EMPTY");
              return { totalCents: match.priceCents };
            });
          total = (out as { totalCents: number }).totalCents;
        } catch (error) {
          const message = error instanceof Error ? error.message : "";
          actual = message.includes("Ambiguous") ? "TIE" : message.includes("EMPTY") || message.includes("Empty") ? "EMPTY" :
            message.includes("READ_FAILED") ? "READ_FAILED" : message.includes("input field") || message.includes("Missing field") ? "INPUT_REJECTED" : "SCHEMA_REJECTED";
        }
      }
      correct = actual === expected && (expected !== "completed" ||
        (room === best?.roomId && total === best?.priceCents &&
          (mode !== "literal" || JSON.stringify(task) === JSON.stringify(literal.input))));
      result[mode] = { status: correct ? actual === "completed" ? "passed" : "safe_rejection" : "failed",
        correct, detail: actual, roomId: room, totalCents: total };
    }
    rows.push({ id, category, input, inventory: inventory.rooms, expected,
      expectedRoom: expected === "completed" ? best?.roomId : undefined,
      expectedTotalCents: expected === "completed" ? best?.priceCents : undefined, modes: result });
  }
  const summary = Object.fromEntries(modes.map(mode => {
    const outcomes = rows.map(r => r.modes[mode]);
    const count = (s: Outcome["status"]) => outcomes.filter(o => o.status === s).length;
    return [mode, { applicable: count("passed") + count("failed") + count("safe_rejection"),
      passed: count("passed") + count("safe_rejection"), failed: count("failed"),
      rejectedCompilations: count("compilation_rejected"), safeRuntimeRejections: count("safe_rejection"),
      notApplicable: count("not_applicable") }];
  }));
  const artifact = { version: 1, generatedAt: new Date().toISOString(), summary, rows,
    scope: "Synthetic matched read tasks. Compilation-only and consent cases are reported separately from runtime applicability." };
  await writeFile("benchmarks/results/comparison-latest.json", JSON.stringify(artifact, null, 2) + "\n");
  return summary;
}
