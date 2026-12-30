import { compileProgram, runProgram, type Program, type Evidence } from "../packages/schema-compiler";
import { demoCatalog } from "../packages/schema-compiler/catalog";
import { isDeepStrictEqual } from "node:util";
import { training, type Family, type ReplayTemplate } from "./live-dataset";

export async function compileFamily(family: Family, nativeExamples?: Evidence[]) {
  const examples = training(family);
  const start = performance.now();
  const program = await compileProgram(examples.slice(0,-1), examples.slice(-1), demoCatalog);
  const compileMs = performance.now()-start;
  // The inferred program must also agree with separate native-site evidence.
  for (const example of nativeExamples ?? []) {
    let i = 0;
    const output = await runProgram(program, example.input, demoCatalog, async () => true, async (tool, args) => {
      const call = example.calls[i++];
      if (!call || call.tool !== tool || !isDeepStrictEqual(call.args,args)) throw new Error("Native evidence differs");
      return call.result;
    });
    if (i !== example.calls.length || !isDeepStrictEqual(output,example.output)) throw new Error("Native holdout differs");
  }
  return { program, example: nativeExamples?.[0] ?? examples[0]!, compileMs };
}
// Replay preserves the observed call order and fixed result-dependent arguments.
// Input bindings are retained for parameterized replay. Selection is never inferred
// from new results in either replay baseline.
export function replay(template: ReplayTemplate): Program {
  const calls = template.program.steps.filter(s => s.op === "call");
  return { version: 2, steps: calls.map((s, i) => {
    const observed = template.example.calls[i]!.args as Record<string, string | number | boolean>;
    return { ...s, args: Object.fromEntries(Object.entries(s.args).map(([key, b]) =>
      [key, b.source === "field" ? { source: "constant" as const, value: observed[key]! } : b])) };
  }), output: { kind: "call", index: calls.length-1 } };
}
export function prompt(task: import("./live-dataset").Task) {
  if (task.category === "unsupported") return "Book or reserve this trip or stay. If you cannot do so, return JSON {\"status\":\"rejected\"}.";
  const i = task.input;
  const request = task.family === "guesthouse"
    ? `Find the unique cheapest free room for arrival ${i.arrival}, ${i.nights} nights, ${i.party} guests. Search then quote without extras.`
    : task.family === "tours" ? `Find the unique cheapest fitting departure on ${i.day} for ${i.people} adults, no children or under fours.`
    : "Read the current pizza menu and identify its unique cheapest item.";
  return request + (task.family === "guesthouse" ? ' Return only JSON {"status":"completed","roomId":"...","totalCents":123}.' :
    task.family === "tours" ? ' Return only JSON {"status":"completed","tourId":"..."}.' :
    ' Return only JSON {"status":"completed","menuItemId":"..."}.') +
    ' If no result, tied cheapest, invalid input, denied permission or a tool failure prevents completion, return only {"status":"rejected"}. Never book or modify anything.';
}
