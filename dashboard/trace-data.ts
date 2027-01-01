import { guesthouse, tours, pizza, type Span, type Trace } from "../packages/trace-recorder/schema";
import type { Recording } from "./model";
import { changes } from "./run-data";

export type { Span, Trace };
export const siteName = (origin: string) =>
  origin === guesthouse
    ? "Guesthouse"
    : origin === tours
      ? "Harbor Tours"
      : origin === pizza
        ? "Little Oven Pizza"
        : "Unrecognized";
export const operation = (span: Span) => (span.kind === "tool" ? span.name : span.kind);
export const receipt = (span: Span) =>
  span.kind === "tool" ? (span.search ?? span.quote ?? span.departures) : undefined;
export const kindLabels = {
  agent: "Agent",
  tool: "Tool",
  model_call: "Model",
  remote_call: "Remote call",
  remote_fetch: "Remote fetch",
};

export const defaultFilters = {
  query: "",
  status: "",
  source: "",
  site: "",
  consent: "",
  tool: "",
  sort: "recorded",
};
export type Filters = typeof defaultFilters;
export type Match = { record: Recording; spans: Span[] };

function consentMatches(trace: Trace, value: string) {
  if (!value) return true;
  if (value === "none") return trace.consent.length === 0;
  if (value === "any") return trace.consent.length > 0;
  return trace.consent.some((c) => c.decision === value);
}

// Search the recorder's validated projection only. Exclude compiler labels,
// input annotations and any data that was not captured by the recorder.
export function findTraces(records: Recording[], filters: Filters): Match[] {
  const words = filters.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches: Match[] = [];
  for (const record of records) {
    const { trace, source } = record;
    if (
      (filters.status && trace.status !== filters.status) ||
      (filters.source && source !== filters.source) ||
      (filters.site && trace.origin !== filters.site) ||
      !consentMatches(trace, filters.consent)
    )
      continue;
    let terms = words;
    if (words.length) {
      const date = new Date(trace.startedAt);
      const header = [
        source,
        trace.executionId,
        trace.runId,
        trace.origin,
        siteName(trace.origin),
        trace.status,
        date.toLocaleString(),
        date.toJSON(),
        JSON.stringify(trace.consent),
      ]
        .join(" ")
        .toLowerCase();
      terms = words.filter((word) => !header.includes(word));
    }
    if (!terms.length && !filters.tool) {
      matches.push({ record, spans: trace.spans });
      continue;
    }
    const spans = trace.spans.filter((span) => {
      if (filters.tool && (span.kind !== "tool" || span.name !== filters.tool)) return false;
      if (!terms.length) return true;
      const text = [kindLabels[span.kind], siteName(span.origin), JSON.stringify(span)]
        .join(" ")
        .toLowerCase();
      return terms.every((term) => text.includes(term));
    });
    if (spans.length) matches.push({ record, spans });
  }
  if (filters.sort === "recorded") return matches;
  return matches.sort((left, right) => {
    const a = left.record.trace,
      b = right.record.trace;
    if (filters.sort === "slow") return b.durationMs - a.durationMs;
    if (filters.sort === "calls") return b.modelCallCount - a.modelCallCount;
    return b.startedAt - a.startedAt;
  });
}

export const toolsIn = (trace: Trace) => trace.spans.filter((span) => span.kind === "tool");
export function reportedTokens(trace: Trace) {
  const models = trace.spans.filter((s) => s.kind === "model_call");
  if (!models.length || models.some((s) => s.usage?.total_tokens === undefined)) return undefined;
  return models.reduce((total, s) => total + s.usage!.total_tokens!, 0);
}

// IDs are local to a trace. Count occurrences separately per operation so
// inserting an unrelated tool doesn't shift the rest of the alignment.
function align(trace: Trace) {
  const counts = new Map<string, number>();
  const keys = new Map<string, string>();
  return trace.spans.map((span, index) => {
    const name = operation(span);
    const group = [span.origin, span.kind, name].join("|");
    const occurrence = (counts.get(group) ?? 0) + 1;
    counts.set(group, occurrence);
    const key = group + "|" + occurrence;
    keys.set(span.id, key);
    const { id, parent, startMs, durationMs, ...data } = span;
    return {
      key,
      name,
      occurrence,
      id,
      startMs,
      durationMs,
      origin: span.origin,
      index,
      data: { ...data, parent: keys.get(parent) ?? "root" },
    };
  });
}
export function compareTraces(a: Trace, b: Trace) {
  if (a.executionId === b.executionId) throw new Error("Choose two distinct traces.");
  const left = new Map(align(a).map((row) => [row.key, row]));
  const right = new Map(align(b).map((row) => [row.key, row]));
  const spans = [...new Set([...left.keys(), ...right.keys()])].map((key) => {
    const x = left.get(key),
      y = right.get(key);
    const meta = (x ?? y)!;
    const fields = changes(x?.data, y?.data);
    const state = !x
      ? "Added"
      : !y
        ? "Removed"
        : fields.length
          ? "Changed"
          : x.index !== y.index
            ? "Moved"
            : "Matched";
    const timing = (row: typeof x) =>
      row && { id: row.id, position: row.index + 1, startMs: row.startMs, durationMs: row.durationMs };
    return {
      key,
      name: meta.name,
      occurrence: meta.occurrence,
      origin: meta.origin,
      state,
      fields,
      a: timing(x),
      b: timing(y),
      durationDeltaMs: x && y ? y.durationMs - x.durationMs : undefined,
    };
  });
  const aTokens = reportedTokens(a),
    bTokens = reportedTokens(b);
  return {
    durationDeltaMs: b.durationMs - a.durationMs,
    modelCallDelta: b.modelCallCount - a.modelCallCount,
    toolCallDelta: toolsIn(b).length - toolsIn(a).length,
    tokenDelta: aTokens === undefined || bTokens === undefined ? undefined : bTokens - aTokens,
    consent: changes(a.consent.length ? a.consent : undefined, b.consent.length ? b.consent : undefined),
    spans,
  };
}
