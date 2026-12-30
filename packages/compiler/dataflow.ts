import { addDays, bindingSchema, type Bindings, type Leaf, type Path, type Rule, type Workflow } from "../workflow-ir";
import { winners, type Rooms } from "../runtime";
import type { Search } from "../trace-recorder/schema";

export type Row = { leaves: Leaf[]; search: Search; rooms: Rooms; selected?: string };

function one<T>(options: T[], name: string): T {
  if (options.length === 0) throw new Error("Unsupported inference for " + name);
  if (options.length > 1) throw new Error("Ambiguous inference for " + name);
  return options[0]!;
}

// Each column describes one path across all training executions. Matching a
// single row never establishes a binding, including when an input is constant.
export function inferBindings(rows: Row[]): Bindings {
  const columns = rows[0]!.leaves.map(({ path }, i) => ({
    path, values: rows.map(row => row.leaves[i]!.value),
  }));
  function infer(name: keyof Bindings) {
    const targets = rows.map(r => r.search.args[name]);
    const candidates: unknown[] = [];
    if (targets.every(v => v === targets[0])) {
      candidates.push({ source: "constant", value: targets[0] });
    }
    for (const column of columns) {
      if (column.values.every((v, i) => v === targets[i]))
        candidates.push({ source: "input", path: column.path });
    }
    if (name === "checkOut") {
      for (const date of columns) for (const days of columns) {
        if (date.values.every((v, i) => {
          const n = days.values[i];
          return v === rows[i]!.search.args.checkIn && typeof n === "number" && addDays(v, n) === targets[i];
        })) {
          if (new Set(days.values).size < 2) throw new Error("Ambiguous constant date offset");
          candidates.push({ source: "dateOffset", datePath: date.path, daysPath: days.path });
        }
      }
    }
    return one(candidates, name);
  }
  return bindingSchema.parse({ checkIn: infer("checkIn"), checkOut: infer("checkOut"), guests: infer("guests") });
}

export function inferSelection(rows: Row[]): Rule {
  // Competing explanations veto a choice. Do not emit a literal ID, a
  // fixed position, a first/last fallback, or a tie breaker.
  const positions = rows.map(r => r.rooms.findIndex(room => room.roomId === r.selected));
  if (positions.includes(-1)) throw new Error("Quote does not reference an available room");
  if (new Set(rows.map(r => r.selected)).size < 2 || new Set(positions).size < 2 ||
      positions.every((p, i) => p === rows[i]!.rooms.length - 1))
    throw new Error("Ambiguous selection: constant room or position");
  const candidates: Rule[] = [];
  for (const op of ["ARG_MIN", "ARG_MAX"] as const) {
    for (const by of ["priceCents", "sleeps"] as const) {
      const matches = rows.every(r => winners(r.rooms, { op, by }).some(room => room.roomId === r.selected));
      if (matches) candidates.push({ op, by });
    }
  }
  const rule = one(candidates, "room selection");
  if (rows.some(r => winners(r.rooms, rule).length !== 1)) throw new Error("Ambiguous training tie");
  return rule;
}

// The inspectable DAG is derived from the same references the interpreter
// checks. Nodes are ordered by definition. No temporal edge is data evidence.
export function dataflow({ steps }: Workflow) {
  const nodes: { id: string; kind: string }[] = [];
  const edges: { from: string; to: string; field: string }[] = [];
  function source(path: Path) {
    const id = "input:" + JSON.stringify(path);
    if (!nodes.some(node => node.id === id)) nodes.push({ id, kind: "input" });
    return id;
  }
  const [first] = steps;
  for (const [arg, b] of Object.entries(first.args)) {
    const id = "arg:" + arg;
    if (b.source === "dateOffset") {
      edges.push({ from: source(b.datePath), to: id, field: "date" },
        { from: source(b.daysPath), to: id, field: "days" });
    }
    if (b.source !== "input") nodes.push({ id, kind: b.source });
    edges.push({ from: b.source === "input" ? source(b.path) : id, to: first.id, field: arg });
  }
  nodes.push({ id: first.id, kind: first.op });
  if (steps.length === 5) {
    const [, pick, get, call] = steps;
    for (const step of [pick, get, call]) nodes.push({ id: step.id, kind: step.op });
    edges.push(
      { from: pick.from, to: pick.id, field: pick.field + "[]." + pick.by },
      { from: get.from, to: get.id, field: get.field },
      { from: call.args.roomIdFrom, to: call.id, field: "roomId" },
      { from: first.id, to: call.id, field: "args" },
    );
  }
  nodes.push({ id: "return", kind: "RETURN" });
  edges.push({ from: steps.length === 5 ? steps[4].from : steps[1].from, to: "return", field: "receipt" });
  return { nodes, edges };
}
