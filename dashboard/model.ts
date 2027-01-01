import { z } from "zod";
import { workflowSchema, addDays, type Workflow, type Path } from "../packages/workflow-ir";
import { traceSchema, guesthouse, tours, type Trace } from "../packages/trace-recorder";
import type { RunReport } from "../packages/runtime/session";
import { programSchema, type Program } from "../packages/schema-compiler";
import type { bridge } from "../examples/guesthouse";
import example from "../examples/lowest-price.workflow.json";
import captures from "./data/recordings.json";
import snapshot from "./data/snapshot.json";
import { governanceSchema, type Governance } from "./governance-data";

export type Host = typeof bridge;
export type StoredWorkflow = Workflow | Program;
export type Saved = { name: string; workflow: StoredWorkflow; id: string; at: number; sampleInput?: unknown; governance?: Governance };
export type Recording = { trace: Trace; input?: unknown; output?: unknown; source: string };
export type Entry = {
  workflowId: string;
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
  workflowId: original.id,
  name: original.name,
  source: "Reference",
})) as Entry[];
export const sourceLabel = "Chrome " + snapshot.browser.split(".")[0] + " on " + snapshot.today;
export const recordings: Recording[] = [...captures.training, ...captures.heldOut].map((item) => ({
  input: item.input,
  trace: traceSchema.parse(localFixture(item.trace)),
  source: "Scripted test",
}));
export const pretty = (value: unknown) => JSON.stringify(value, null, 2);
export const fmt = (n: number) => n.toFixed(1);
export const clock = (t: number) => new Date(t).toLocaleTimeString("en-GB");
export const today = () => new Date().toISOString().slice(0, 10);
export const outcome = (r: Entry) =>
  r.report.status === "completed" ? "completed" : r.report.guard ? "guarded" : "other";
export function stats(rows: Entry[]) {
  const sorted = rows.map((r) => r.report.durationMs).sort((a, b) => a - b);
  const n = rows.length;
  const completed = rows.filter((r) => outcome(r) === "completed").length;
  const guarded = rows.filter((r) => outcome(r) === "guarded").length;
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
  workflow: z.union([workflowSchema, programSchema]),
  sampleInput: z.unknown().optional(),
  governance: governanceSchema.optional(),
});
const storedSchema = savedSchema.extend({ storageVersion: z.literal(2) });
// Legacy records keep their original v1 program. Conversion requires new
// evidence and explicit recompilation; no semantics are guessed on read.
export function parseStored(value: unknown): Saved {
  const current = storedSchema.safeParse(value);
  if (current.success) {
    const { storageVersion: _, ...item } = current.data;
    return item;
  }
  return savedSchema.parse(value);
}
export function importProgram(text: string): StoredWorkflow {
  if (text.length > 512 * 1024) throw new Error("Workflow too large");
  return z.union([workflowSchema, programSchema]).parse(JSON.parse(text));
}
export function openLibrary() {
  return new Promise<IDBDatabase>((ok, fail) => {
    const req = indexedDB.open("agentjit-console", 3);
    let blocked = false;
    req.onupgradeneeded = (e) => {
      if (e.oldVersion < 1) req.result.createObjectStore("programs", { keyPath: "id" });
      if (e.oldVersion < 2) req.result.createObjectStore("presets");
      if (e.oldVersion < 3) req.result.createObjectStore("favorites");
    };
    req.onblocked = () => {
      blocked = true;
      fail(new Error("Close older dashboard tabs and reload."));
    };
    req.onsuccess = () => {
      if (blocked) return req.result.close();
      req.result.onversionchange = () => req.result.close();
      ok(req.result);
    };
    req.onerror = () => fail(req.error);
  });
}
export type LibraryData = { items: Saved[]; favorites: Set<string> };
// Compare and update in one transaction so a stale tab cannot restore a
// deleted workflow or overwrite a newer review.
export async function updateStoredGovernance(item: Saved, governance: Governance, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const db = await openLibrary();
  try {
    await new Promise<void>((ok, fail) => {
      const tx = db.transaction("programs", "readwrite");
      const store = tx.objectStore("programs");
      let error: Error | undefined;
      const abort = () => { try { tx.abort(); } catch { /* Transaction already finished. */ } };
      const cleanup = () => signal?.removeEventListener("abort", abort);
      signal?.addEventListener("abort", abort, { once: true });
      const req = store.get(item.id);
      req.onsuccess = () => {
        try {
          signal?.throwIfAborted();
          const current = req.result && parseStored(req.result);
          if (!current || JSON.stringify(current) !== JSON.stringify(savedSchema.parse(item)))
            throw new Error("Workflow changed or was deleted. Reload before reviewing.");
          store.put(storedSchema.parse({ ...current, governance, storageVersion: 2 }));
        } catch (e) { error = e instanceof Error ? e : new Error("Workflow update failed"); abort(); }
      };
      tx.oncomplete = () => { cleanup(); ok(); };
      tx.onabort = () => { cleanup(); fail(error ?? signal?.reason ?? tx.error ?? new Error("Workflow update cancelled")); };
      if (signal?.aborted) abort();
    });
  } finally { db.close(); }
  return library("get");
}
export async function library(mode: "get" | "put" | "delete" | "favorite" | "unfavorite", item?: Saved) {
  const db = await openLibrary();
  try {
    return await new Promise<LibraryData>((ok, fail) => {
      const stores = ["programs", "favorites"];
      if (mode === "delete") stores.push("presets");
      const tx = db.transaction(stores, "readwrite");
      const store = tx.objectStore("programs");
      const stars = tx.objectStore("favorites");
      if (mode === "put") store.put(storedSchema.parse({ ...item, storageVersion: 2 }));
      if (mode === "delete" && item) {
        store.delete(item.id);
        tx.objectStore("presets").delete(item.id);
        stars.delete(item.id);
      }
      if (mode === "unfavorite" && item) stars.delete(item.id);
      const req = store.getAll();
      const favorites = new Set<string>();
      let items: Saved[] = [];
      req.onsuccess = () => {
        for (const raw of req.result) {
          try {
            const parsed = parseStored(raw);
            items.push(parsed);
            if (raw.storageVersion === undefined) store.put({ ...parsed, storageVersion: 2 });
          } catch { /* Preserve invalid records for recovery. */ }
        }
        // Never restore a deleted workflow from a stale tab by starring it.
        if (mode === "favorite" && item) {
          if (item.id !== original.id && !items.some(s => s.id === item.id)) return tx.abort();
          stars.put(true, item.id);
        }
        const keys = stars.getAllKeys();
        keys.onsuccess = () => {
          for (const key of keys.result) if (typeof key === "string") favorites.add(key);
        };
      };
      tx.oncomplete = () => ok({ items: items.sort((a, b) => b.at - a.at), favorites });
      tx.onabort = () => fail(tx.error);
    });
  } finally {
    db.close();
  }
}
