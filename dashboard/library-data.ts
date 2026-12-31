import { demoCatalog } from "../packages/schema-compiler/catalog";
import { fields, original, type Saved } from "./model";
import { changes } from "./run-data";
import { siteName } from "./trace-data";

export const defaultFilters = {
  query: "",
  source: "",
  site: "",
  version: "",
  inputs: "",
  favorites: false,
  sort: "recent",
};
export type Filters = typeof defaultFilters;

function pathName(path: (string | number)[]) {
  return path
    .map((part, i) => (typeof part === "number" ? "[" + part + "]" : (i ? "." : "") + part))
    .join("");
}

// Use declared bindings and the host's read catalog. Never index sample data or presets.
export function describeWorkflow(item: Saved) {
  const { workflow } = item;
  const inputs = new Set<string>();
  const tools: string[] = [];
  const origins = new Set<string>();
  const selections: string[] = [];
  let unknown = false;
  if (workflow.version === 1) {
    origins.add(workflow.origin);
    fields(workflow).forEach((field) => inputs.add(pathName(field.path)));
    for (const step of workflow.steps) {
      if (step.op === "TOOL_CALL") tools.push(step.tool);
      if (step.op === "ARG_MIN" || step.op === "ARG_MAX") selections.push(step.op + " " + step.by);
    }
  } else {
    for (const step of workflow.steps) {
      if (step.op === "select") {
        selections.push(step.mode + " " + step.list + "." + step.by);
        continue;
      }
      tools.push(step.tool);
      const contract = Object.hasOwn(demoCatalog, step.tool) ? demoCatalog[step.tool] : undefined;
      if (contract?.effect === "read") origins.add(contract.origin);
      else unknown = true;
      for (const binding of Object.values(step.args)) {
        if (binding.source === "input") inputs.add(pathName(binding.path));
        if (binding.source === "offset") {
          inputs.add(pathName(binding.date));
          inputs.add(pathName(binding.days));
        }
      }
    }
  }
  const site =
    unknown || !origins.size
      ? "Unrecognized"
      : origins.size === 1
        ? siteName([...origins][0]!)
        : "Multiple sites";
  const source = item.id === original.id ? "Bundled" : "Saved";
  const search = [
    item.name,
    item.id,
    source,
    site,
    ...origins,
    ...tools,
    ...inputs,
    ...selections,
    "IR v" + workflow.version,
    ...workflow.steps.map((s) => s.op),
  ]
    .join(" ")
    .toLowerCase();
  return { item, source, site, origins: [...origins], tools, inputs: [...inputs], selections, search };
}
export type WorkflowInfo = ReturnType<typeof describeWorkflow>;

export function findWorkflows(entries: WorkflowInfo[], filters: Filters, favorites: ReadonlySet<string>) {
  const words = filters.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return entries
    .filter(
      (row) =>
        (!filters.favorites || favorites.has(row.item.id)) &&
        (!filters.source || filters.source === row.source) &&
        (!filters.version || filters.version === String(row.item.workflow.version)) &&
        (!filters.site || filters.site === row.site) &&
        (!filters.inputs || (filters.inputs === "required") === row.inputs.length > 0) &&
        words.every((word) => row.search.includes(word)),
    )
    .sort(({ item: a }, { item: b }) => {
      if (filters.sort === "name")
        return a.name.localeCompare(b.name, undefined, { numeric: true }) || b.at - a.at;
      if (filters.sort === "oldest") return a.at - b.at;
      if (filters.sort === "steps") return b.workflow.steps.length - a.workflow.steps.length || b.at - a.at;
      if (filters.sort === "favorites")
        return Number(favorites.has(b.id)) - Number(favorites.has(a.id)) || b.at - a.at;
      return b.at - a.at;
    });
}

export function compareWorkflows(a: Saved, b: Saved) {
  if (a.id === b.id) throw new Error("Choose two distinct workflow versions.");
  const difference = changes(a.workflow, b.workflow).map((field) => ({
    ...field,
    kind: field.before === undefined ? "added" : field.after === undefined ? "removed" : "modified",
  }));
  // Library metadata is independent of program semantics. Omit example inputs from exports.
  const snapshot = ({ id, name, at, workflow }: Saved) => ({ id, name, at, workflow });
  return { workflowA: snapshot(a), workflowB: snapshot(b), difference };
}
