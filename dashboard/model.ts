import { z } from "zod";
import { workflowSchema, addDays, type Workflow, type Path } from "../packages/workflow-ir";
import { traceSchema, guesthouse, tours, type Trace } from "../packages/trace-recorder";
import type { RunReport } from "../packages/runtime/session";
import type { bridge } from "../examples/guesthouse";
import example from "../examples/lowest-price.workflow.json";
import captures from "./data/recordings.json";
import snapshot from "./data/snapshot.json";

export type Host = typeof bridge;
export type Saved = { name: string; workflow: Workflow; id: string; at: number };
export type Recording = { trace: Trace; input?: unknown; source: string };
export type Entry = {
  at: number;
  name: string;
  report: RunReport;
  input: unknown;
  source: "Reference" | "Runner" | "Benchmark";
  correct?: boolean;
  expected?: unknown;
};
const localFixture = (value: unknown) => JSON.parse(JSON.stringify(value)
  .replaceAll("http://127.0.0.1:8080", guesthouse)
  .replaceAll("http://localhost:8081", tours));
export const original: Saved = {
  id: "builtin",
  name: "Lowest room price",
  workflow: workflowSchema.parse(localFixture(example)),
  at: 0,
};
export const reference = snapshot.rows.map((row) => ({
  ...row,
  name: original.name,
  source: "Reference",
})) as Entry[];
export const sourceLabel = "Chrome " + snapshot.browser.split(".")[0] + " · " + snapshot.today;
export const recordings: Recording[] = [...captures.training, ...captures.heldOut].map((item) => ({
  input: item.input,
  trace: traceSchema.parse(localFixture(item.trace)),
  source: "Scripted test",
}));
export const pretty = (value: unknown) => JSON.stringify(value, null, 2);
export const fmt = (n: number) => n.toFixed(1);
export const clock = (t: number) => new Date(t).toLocaleTimeString("en-GB");
export const today = () => new Date().toISOString().slice(0, 10);
export function stats(rows: Entry[]) {
  const sorted = rows.map((r) => r.report.durationMs).sort((a, b) => a - b);
  const n = rows.length;
  const completed = rows.filter((r) => r.report.status === "completed").length;
  const guarded = rows.filter((r) => r.report.guard && r.report.status !== "completed").length;
  const median = n ? (sorted[Math.floor(n / 2)]! + sorted[Math.floor((n - 1) / 2)]!) / 2 : 0;
  return {
    n,
    completed,
    guarded,
    other: n - completed - guarded,
    median,
    p95: sorted[Math.ceil(0.95 * n) - 1] ?? 0,
    calls: rows.reduce((s, r) => s + r.report.modelCallCount, 0),
    rate: n ? Math.round((completed / n) * 1000) / 10 : 0,
  };
}
export function download(name: string, data: unknown) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([pretty(data)], { type: "application/json" }));
  a.download = name + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function fields(workflow: Workflow) {
  const result = new Map<string, { path: Path; type: "date" | "number"; value: string; max?: number }>();
  function bind(path: Path, type: "date" | "number", value: string, max?: number) {
    result.set(JSON.stringify(path), { path, type, value, max });
  }
  for (const [name, b] of Object.entries(workflow.steps[0].args)) {
    if (b.source === "dateOffset") {
      bind(b.datePath, "date", addDays(today(), 80));
      bind(b.daysPath, "number", "3", 14);
    } else if (b.source === "input") {
      if (name === "guests") bind(b.path, "number", "2", 4);
      else bind(b.path, "date", addDays(today(), name === "checkIn" ? 80 : 83));
    }
  }
  return [...result.values()];
}
export function buildInput(defs: ReturnType<typeof fields>, values: string[]) {
  const data: Record<string, unknown> = {};
  defs.forEach(({ path, type }, index) => {
    let target = data;
    path.forEach((key, i) => {
      if (i === path.length - 1) target[key] = type === "date" ? values[index] : Number(values[index]);
      else {
        if (!Object.hasOwn(target, key)) target[key] = typeof path[i + 1] === "number" ? [] : {};
        target = target[key] as Record<string, unknown>;
      }
    });
  });
  return data;
}

const savedSchema = z.strictObject({
  id: z.uuid(),
  name: z.string().min(1).max(60),
  at: z.int().positive(),
  workflow: workflowSchema,
});
export async function library(mode: "get" | "put" | "delete", item?: Saved) {
  const db = await new Promise<IDBDatabase>((ok, fail) => {
    const req = indexedDB.open("agentjit-console", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("programs", { keyPath: "id" });
    req.onsuccess = () => ok(req.result);
    req.onerror = () => fail(req.error);
  });
  try {
    return await new Promise<Saved[]>((ok, fail) => {
      const tx = db.transaction("programs", mode === "get" ? "readonly" : "readwrite");
      const store = tx.objectStore("programs");
      if (mode === "put") store.put(savedSchema.parse(item));
      if (mode === "delete" && item) store.delete(item.id);
      const req = store.getAll();
      tx.oncomplete = () =>
        ok(req.result.flatMap((r) => savedSchema.safeParse(r).data ?? []).sort((a, b) => b.at - a.at));
      tx.onabort = () => fail(tx.error);
    });
  } finally {
    db.close();
  }
}
