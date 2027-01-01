import { z } from "zod";

// Catalogs are supplied by the trusted host, never imported from a workflow or trace.
export type Contract = {
  origin: string; effect: "read" | "write" | "irreversible";
  args: z.ZodType; result: z.ZodType;
  lists?: Record<string, { numeric: string[]; fields: string[] }>;
  validateArgs?: (args: unknown, previous: RecordedCall[]) => void;
  validate?: (args: unknown, result: unknown, previous: RecordedCall[]) => void;
};
export type Catalog = Record<string, Contract>;
type Scalar = string | number | boolean;
const key = z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,39}$/)
  .refine(k => !["constructor", "prototype"].includes(k));
const path = z.array(key).min(1).max(5);
const scalar = z.union([z.string().max(256), z.number().finite(), z.boolean()]);
const binding = z.discriminatedUnion("source", [
  z.strictObject({ source: z.literal("input"), path }),
  z.strictObject({ source: z.literal("constant"), value: scalar }),
  z.strictObject({ source: z.literal("offset"), date: path, days: path }),
  z.strictObject({ source: z.literal("field"), selection: z.int().min(0).max(15), field: key }),
]);
const call = z.strictObject({ op: z.literal("call"), tool: key, args: z.record(key, binding) });
const select = z.strictObject({
  op: z.literal("select"), call: z.int().min(0).max(15), list: key, by: key, mode: z.enum(["min", "max"]),
  tieField: key.optional(),
});
export const programSchema = z.strictObject({
  version: z.literal(2), steps: z.array(z.discriminatedUnion("op", [call, select])).min(1).max(16),
  output: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("call"), index: z.int().min(0).max(15) }),
    z.strictObject({ kind: z.literal("selection"), index: z.int().min(0).max(15), field: key }),
  ]),
});
export type Program = z.infer<typeof programSchema>;
type Binding = z.infer<typeof binding>;
export type RecordedCall = { tool: string; args: unknown; result: unknown };
export type Evidence = {
  id: string; input: unknown; calls: RecordedCall[]; output: unknown;
  consent: unknown[]; status: "ok" | "error";
};
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.getPrototypeOf(value) !== Object.prototype) throw new Error("Expected plain object");
  return value as Record<string, unknown>;
}
function read(value: unknown, p: string[]): unknown {
  for (const part of p) {
    const descriptor = Object.getOwnPropertyDescriptor(object(value), key.parse(part));
    if (!descriptor || !("value" in descriptor)) throw new Error("Missing field");
    value = descriptor.value;
  }
  return value;
}
function leaves(value: unknown, prefix: string[] = [], out: { path: string[]; value: Scalar }[] = []) {
  if (prefix.length > 5 || out.length >= 32) throw new Error("Input exceeds bounds");
  const parsed = scalar.safeParse(value);
  if (parsed.success && prefix.length) out.push({ path: prefix, value: parsed.data });
  else {
    const names = Object.keys(object(value)).sort();
    if (names.length > 16 || (!names.length && prefix.length)) throw new Error("Invalid input fields");
    for (const name of names) leaves(read(value, [key.parse(name)]), [...prefix, name], out);
  }
  return out;
}
function equal(a: unknown, b: unknown): boolean {
  function canonical(v: unknown): unknown {
    if (Array.isArray(v)) return v.map(canonical);
    if (v && typeof v === "object") return Object.fromEntries(
      Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, canonical(x)]));
    return v;
  }
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}
function offset(date: unknown, days: unknown) {
  if (!z.iso.date().safeParse(date).success || !z.int().min(1).max(365).safeParse(days).success)
    throw new Error("Invalid date offset");
  const d = new Date(String(date) + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + Number(days));
  return d.toISOString().slice(0, 10);
}
function contract(catalog: Catalog, tool: string) {
  const c = Object.hasOwn(catalog, tool) ? catalog[tool] : undefined;
  if (!c || c.effect !== "read") throw new Error("Tool is not an authorized read");
  return c;
}
function choose(result: unknown, c: Contract, list: string, by: string, mode: "min" | "max", tieField?: string) {
  const spec = c.lists?.[list];
  if (!spec?.numeric.includes(by)) throw new Error("Unreviewed selection");
  const rows = read(result, [list]);
  if (!Array.isArray(rows) || !rows.length || rows.length > 100) throw new Error("Empty or invalid list");
  const scores = rows.map(row => z.number().finite().parse(read(row, [by])));
  const best = mode === "min" ? Math.min(...scores) : Math.max(...scores);
  const matches = rows.filter((_, i) => scores[i] === best);
  if (tieField && !spec.fields.includes(tieField)) throw new Error("Unreviewed tie field");
  if (matches.length !== 1 && (!tieField || !matches.every(row => equal(read(row, [tieField]), read(matches[0], [tieField])))))
    throw new Error("Ambiguous selection");
  return matches[0] as unknown;
}
export type Dispatch = (tool: string, args: unknown, origin: string) => Promise<unknown>;
export type Permission = (tool: string, origin: string) => Promise<boolean>;

type Selections = Map<number, { value: unknown; fields: string[] }>;
function resolveCall(step: Extract<Program["steps"][number], { op: "call" }>, input: unknown,
  selections: Selections, c: Contract) {
  const args: Record<string, unknown> = {};
  for (const [name, b] of Object.entries(step.args)) {
    if (b.source === "input") args[name] = read(input, b.path);
    else if (b.source === "constant") args[name] = b.value;
    else if (b.source === "offset") args[name] = offset(read(input, b.date), read(input, b.days));
    else {
      const s = selections.get(b.selection);
      if (!s?.fields.includes(b.field)) throw new Error("Invalid selection reference");
      args[name] = read(s.value, [b.field]);
    }
  }
  return c.args.parse(args);
}

// Pure preflight for the runner and saved inputs. Later selections and
// result-dependent arguments still require fresh reads at execution time.
export function prepareProgram(raw: unknown, input: unknown, catalog: Catalog) {
  const program = programSchema.parse(raw);
  const inputPaths = leaves(input).map(l => JSON.stringify(l.path));
  const used = new Set<string>();
  const kinds = new Map<number, { kind: "call"; contract: Contract } | { kind: "select"; fields: string[] }>();
  // Check the complete graph before requesting any permission or dispatch.
  for (const [i, step] of program.steps.entries()) {
    if (step.op === "select") {
      const source = kinds.get(step.call);
      const list = source?.kind === "call" ? source.contract.lists?.[step.list] : undefined;
      if (!list?.numeric.includes(step.by) || (step.tieField && !list.fields.includes(step.tieField)))
        throw new Error("Invalid selection reference");
      kinds.set(i, { kind: "select", fields: step.tieField ? [step.tieField] : list.fields });
    } else {
      const c = contract(catalog, step.tool);
      for (const b of Object.values(step.args)) {
        if (b.source === "input") used.add(JSON.stringify(b.path));
        else if (b.source === "offset") { used.add(JSON.stringify(b.date)); used.add(JSON.stringify(b.days)); }
        else if (b.source === "field") {
          const s = kinds.get(b.selection);
          if (s?.kind !== "select" || !s.fields.includes(b.field)) throw new Error("Invalid selection reference");
        }
      }
      kinds.set(i, { kind: "call", contract: c });
    }
  }
  const out = kinds.get(program.output.index);
  if (program.output.kind === "call" ? out?.kind !== "call" :
      out?.kind !== "select" || !out.fields.includes(program.output.field)) throw new Error("Invalid output");
  if (inputPaths.length !== used.size || inputPaths.some(p => !used.has(p))) throw new Error("Unexpected or missing input field");
  const first = program.steps[0]!;
  if (first.op !== "call") throw new Error("Invalid first step");
  const firstArgs = resolveCall(first, input, new Map(), contract(catalog, first.tool));
  return { program, firstArgs };
}

// Each call needs an affirmative host permission. Dispatch must recheck the live
// manifest, schema and effect and use the site's native consent aware dispatcher.
export async function runProgram(raw: unknown, input: unknown, catalog: Catalog,
  permit: Permission, dispatch: Dispatch): Promise<unknown> {
  const { program, firstArgs } = prepareProgram(raw, input, catalog);
  const values = new Map<number, unknown>();
  const calls = new Map<number, Contract>();
  const selections: Selections = new Map();
  const previous: RecordedCall[] = [];
  for (const [i, step] of program.steps.entries()) {
    if (step.op === "select") {
      const c = calls.get(step.call);
      if (!c) throw new Error("Invalid call reference");
      const value = choose(values.get(step.call), c, step.list, step.by, step.mode, step.tieField);
      selections.set(i, { value, fields: step.tieField ? [step.tieField] : c.lists![step.list]!.fields });
      continue;
    }
    const c = contract(catalog, step.tool);
    const origin = c.origin;
    const parsed = i === 0 ? firstArgs : resolveCall(step, input, selections, c);
    c.validateArgs?.(parsed, previous);
    if (!await permit(step.tool, origin)) throw new Error("Permission declined");
    if (catalog[step.tool] !== c || c.origin !== origin || c.effect !== "read") throw new Error("Tool changed during permission");
    const result = c.result.parse(await dispatch(step.tool, parsed, origin));
    c.validate?.(parsed, result, previous);
    values.set(i, result);
    previous.push({ tool: step.tool, args: parsed, result });
    calls.set(i, c);
  }
  if (program.output.kind === "call") {
    if (!calls.has(program.output.index)) throw new Error("Invalid output");
    return values.get(program.output.index);
  }
  const s = selections.get(program.output.index);
  if (!s?.fields.includes(program.output.field)) throw new Error("Invalid output field");
  return read(s.value, [program.output.field]);
}

function unique<T>(items: T[], label: string): T {
  if (items.length !== 1) throw new Error((items.length ? "Ambiguous " : "Unsupported ") + label);
  return items[0]!;
}

// Attach the failing evidence to a rejection without exposing the rest of the
// dataset or changing which programs are accepted.
export class EvidenceError extends Error {
  constructor(readonly evidenceId: string, readonly stage: "Evidence" | "Training" | "Holdout",
    message: string, readonly callIndex?: number,
    readonly mismatch?: { observed: unknown; predicted: unknown }) {
    super(message);
    this.name = "EvidenceError";
  }
}

function evidenceFailure(error: unknown) {
  if (error instanceof z.ZodError) {
    const path = error.issues[0]?.path.join(".");
    return path ? "Invalid schema field " + path : "Invalid input or receipt schema";
  }
  return error instanceof Error ? error.message : "Invalid evidence";
}

export async function compileProgram(training: Evidence[], holdout: Evidence[], catalog: Catalog): Promise<Program> {
  if (training.length < 2 || !holdout.length || training.length + holdout.length > 128)
    throw new Error("Require two training examples and a holdout");
  const ids = new Set<string>();
  const inputs = new Set<string>();
  for (const e of [...training, ...holdout]) {
    let callIndex: number | undefined;
    try {
      const inputLeaves = leaves(e.input);
      const input = JSON.stringify(inputLeaves);
      if (!e.id || ids.has(e.id)) throw new Error("Missing or duplicate evidence ID");
      if (inputLeaves.length > 0 && inputs.has(input)) throw new Error("Found duplicate task input");
      if (e.consent.length) throw new Error("Consent decisions cannot be compiled");
      if (e.status !== "ok" || !e.calls.length || e.calls.length > 7) throw new Error("Invalid tool sequence");
      ids.add(e.id);
      if (inputLeaves.length) inputs.add(input);
      for (const [index, call] of e.calls.entries()) {
        callIndex = index;
        const c = contract(catalog, call.tool);
        c.args.parse(call.args); c.result.parse(call.result);
      }
    } catch (error) {
      throw new EvidenceError(e.id, "Evidence", evidenceFailure(error), callIndex);
    }
  }
  const first = training[0]!;
  const inconsistent = training.find(e => !equal(e.calls.map(c => c.tool), first.calls.map(c => c.tool)));
  if (inconsistent) throw new EvidenceError(inconsistent.id, "Training", "Inconsistent call sequence");
  const columns = leaves(first.input).map(l => ({
    path: l.path, values: training.map(e => {
      try { return read(e.input, l.path); }
      catch { throw new EvidenceError(e.id, "Training", "Missing input field " + l.path.join(".")); }
    }),
  }));
  const steps: Program["steps"] = [];
  const selections: { index: number; call: number; list: string; by: string; mode: "min" | "max" }[] = [];
  const callIndexes: number[] = [];
  function candidates(callIndex: number, field: string | undefined, targets: unknown[]): Binding[] {
    const options: Binding[] = [];
    if (targets.every(v => equal(v, targets[0]))) {
      const v = scalar.safeParse(targets[0]);
      if (v.success) options.push({ source: "constant", value: v.data });
    }
    for (const col of columns) if (col.values.every((v, i) => equal(v, targets[i])))
      options.push({ source: "input", path: col.path });
    for (const date of columns) for (const days of columns) {
      try {
        if (new Set(days.values).size > 1 && date.values.every((v, i) => offset(v, days.values[i]) === targets[i]))
          options.push({ source: "offset", date: date.path, days: days.path });
      } catch { /* not a date and day pair */ }
    }
    for (let n = 0; n < callIndex; n++) {
      const c = contract(catalog, first.calls[n]!.tool);
      for (const [list, spec] of Object.entries(c.lists ?? {})) for (const by of spec.numeric)
        for (const mode of ["min", "max"] as const) for (const f of spec.fields) {
          try {
            const chosen = training.map(e => choose(e.calls[n]!.result, c, list, by, mode));
            if (chosen.every((v, i) => equal(read(v, [f]), targets[i])) &&
                new Set(targets.map(v => JSON.stringify(v))).size > 1) {
              // Materialize only if this hypothesis is actually used.
              const index = selections.findIndex(s => s.call === callIndexes[n] && s.list === list && s.by === by && s.mode === mode);
              const token = index >= 0 ? selections[index]!.index : steps.length;
              options.push({ source: "field", selection: token, field: f });
              pending.set(token + ":" + f, { call: callIndexes[n]!, list, by, mode });
            }
          } catch { /* invalid or tied hypothesis */ }
        }
    }
    void field;
    return options;
  }
  const pending = new Map<string, Omit<(typeof selections)[number], "index">>();
  for (const [n, observed] of first.calls.entries()) {
    const args: Record<string, Binding> = {};
    for (const name of Object.keys(object(observed.args)).sort()) {
      const targets = training.map(e => read(e.calls[n]!.args, [name]));
      let b = unique(candidates(n, name, targets), "binding " + name);
      if (b.source === "field") {
        const p = pending.get(b.selection + ":" + b.field)!;
        const existing = selections.find(s => s.call === p.call && s.list === p.list && s.by === p.by && s.mode === p.mode);
        if (existing) b = { ...b, selection: existing.index };
        else {
          const index = steps.length;
          steps.push({ op: "select", ...p });
          selections.push({ index, ...p });
          b = { ...b, selection: index };
        }
      }
      args[name] = b;
    }
    callIndexes.push(steps.length);
    steps.push({ op: "call", tool: observed.tool, args });
  }
  // A structured goal can be the last receipt or a selected field from it.
  const last = first.calls.length - 1;
  const outputs: Program["output"][] = [];
  const goalCandidates: { list: string; by: string; mode: "min" | "max"; field: string }[] = [];
  if (training.every(e => equal(e.output, e.calls[last]!.result)))
    outputs.push({ kind: "call", index: callIndexes[last]! });
  const c = contract(catalog, first.calls[last]!.tool);
  for (const [list, spec] of Object.entries(c.lists ?? {})) for (const by of spec.numeric)
    for (const mode of ["min", "max"] as const) for (const field of spec.fields) {
      try {
        if (training.every(e => equal(read(choose(e.calls[last]!.result, c, list, by, mode, field), [field]), e.output))) {
          // Store candidate separately until ambiguity has been ruled out.
          goalCandidates.push({ list, by, mode, field });
        }
      } catch { /* invalid or tied hypothesis */ }
    }
  if (outputs.length + goalCandidates.length !== 1) throw new Error("Ambiguous or unsupported output");
  let output = outputs[0];
  if (!output) {
    const goal = goalCandidates[0]!;
    const index = steps.length;
    steps.push({ op: "select", call: callIndexes[last]!, list: goal.list, by: goal.by, mode: goal.mode, tieField: goal.field });
    output = { kind: "selection", index, field: goal.field };
  }
  const program = programSchema.parse({ version: 2, steps, output });
  for (const [index, e] of [...training, ...holdout].entries()) {
    let cursor = 0;
    const stage = index < training.length ? "Training" : "Holdout";
    try {
      const result = await runProgram(program, e.input, catalog, async () => true, async (tool, args) => {
        const call = e.calls[cursor];
        if (!call || tool !== call.tool) throw new EvidenceError(e.id, stage, "Predicted call differs", cursor);
        if (!equal(args, call.args)) {
          const expected = object(call.args);
          const predicted = object(args);
          const field = Object.keys(predicted).find(key => !equal(predicted[key], expected[key]));
          throw new EvidenceError(e.id, stage, "Predicted call differs" + (field ? " for " + field : ""), cursor,
            field ? { observed: expected[field], predicted: predicted[field] } : undefined);
        }
        cursor++;
        return call.result;
      });
      if (cursor !== e.calls.length) throw new Error("Inconsistent call sequence");
      if (!equal(result, e.output)) throw new EvidenceError(e.id, stage,
        stage === "Holdout" ? "Held-out output differs" : "Training output differs", undefined,
        { observed: e.output, predicted: result });
    } catch (error) {
      if (error instanceof EvidenceError) throw error;
      throw new EvidenceError(e.id, stage, evidenceFailure(error));
    }
  }
  return program;
}
