import { z } from "zod";
import { flattenInput, resolveArgs } from "../packages/workflow-ir";
import { prepareProgram } from "../packages/schema-compiler";
import { demoCatalog } from "../packages/schema-compiler/catalog";
import { fields, openLibrary, original, type Entry, type Saved } from "./model";

export function checkInputs(item: Saved, input: unknown) {
  const { workflow } = item;
  if (workflow.version === 1) {
    resolveArgs(workflow.steps[0].args, input);
    const values = new Map(
      flattenInput(input).map(({ path, value }) => [JSON.stringify(path), String(value)]),
    );
    return fields(workflow).map(({ path }) => values.get(JSON.stringify(path))!);
  }
  const { program } = prepareProgram(workflow, input, demoCatalog);
  const origins = new Set(
    program.steps.flatMap((s) => (s.op === "call" ? [demoCatalog[s.tool]!.origin] : [])),
  );
  if (origins.size !== 1) throw new Error("Expected a single reviewed site.");
  return [];
}

export function hasInputs({ workflow }: Saved) {
  return workflow.version === 1
    ? fields(workflow).length > 0
    : workflow.steps.some(
        (s) =>
          s.op === "call" && Object.values(s.args).some((b) => b.source === "input" || b.source === "offset"),
      );
}

const presetSchema = z.strictObject({
  id: z.uuid(),
  name: z.string().trim().min(1).max(48),
  input: z.unknown(),
});
export type Preset = z.infer<typeof presetSchema>;
type Change = { add: Preset } | { remove: string };
const limit = 20;

export function changePresets(item: Saved, stored: unknown, change?: Change): Preset[] {
  const list = z
    .array(presetSchema)
    .max(limit)
    .parse(stored ?? []);
  if (!change) return list;
  if ("remove" in change) return list.filter((p) => p.id !== change.remove);
  const next = presetSchema.parse(change.add);
  if (list.length >= limit) throw new Error("Remove a preset before saving another. Limit 20 per workflow.");
  if (list.some((p) => p.name.toLowerCase() === next.name.toLowerCase()))
    throw new Error("A preset with this name already exists.");
  checkInputs(item, next.input);
  return [next, ...list];
}

// Serialize changes across tabs. A deleted workflow cannot acquire new presets.
export async function presets(item: Saved, change?: Change) {
  const db = await openLibrary();
  try {
    return await new Promise<Preset[]>((resolve, reject) => {
      const tx = db.transaction(["programs", "presets"], change ? "readwrite" : "readonly");
      const store = tx.objectStore("presets");
      const program = tx.objectStore("programs").getKey(item.id);
      const request = store.get(item.id);
      let list: Preset[] = [];
      request.onsuccess = () => {
        try {
          if (item.id !== original.id && !program.result)
            throw new Error("Save this workflow before creating presets.");
          list = changePresets(item, request.result, change);
          if (change) store.put(list, item.id);
        } catch (e) {
          reject(e);
          tx.abort();
        }
      };
      tx.oncomplete = () => resolve(list);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

// Compare structured values by path, independent of JSON object key order.
// Keep array indices, empty containers and explicit nulls distinct from missing fields.
function flatten(value: unknown) {
  const result = new Map<string, unknown>();
  function visit(v: unknown, path: string) {
    if (v === undefined) return;
    if (v !== null && typeof v === "object" && Object.keys(v).length) {
      for (const [key, child] of Object.entries(v)) {
        const suffix = Array.isArray(v)
          ? "[" + key + "]"
          : /^[A-Za-z_]\w*$/.test(key)
            ? (path ? "." : "") + key
            : "[" + JSON.stringify(key) + "]";
        visit(child, path + suffix);
      }
    } else result.set(path || "$", v);
  }
  visit(value, "");
  return result;
}
export function changes(a: unknown, b: unknown) {
  const left = flatten(a),
    right = flatten(b);
  return [...new Set([...left.keys(), ...right.keys()])]
    .sort()
    .filter((key) => JSON.stringify(left.get(key)) !== JSON.stringify(right.get(key)))
    .map((path) => ({ path, before: left.get(path), after: right.get(path) }));
}
export function compareRuns(a: Entry, b: Entry) {
  if (a.report.executionId === b.report.executionId) throw new Error("Choose two distinct executions.");
  const output = (entry: Entry) =>
    entry.report.schemaOutput !== undefined ? entry.report.schemaOutput : entry.report.output;
  return {
    latencyMs: b.report.durationMs - a.report.durationMs,
    modelCalls: b.report.modelCallCount - a.report.modelCallCount,
    inputs: changes(a.input, b.input),
    outputs: changes(output(a), output(b)),
    noOutputs: output(a) === undefined && output(b) === undefined,
  };
}
