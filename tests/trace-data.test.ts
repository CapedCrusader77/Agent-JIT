import { expect, it } from "vitest";
import { recordings } from "../dashboard/model";
import { compareTraces, defaultFilters, findTraces, reportedTokens } from "../dashboard/trace-data";
import { traceSchema, tours } from "../packages/trace-recorder/schema";

const first = recordings[0]!.trace;
const second = recordings[1]!.trace;

it("requires the search and tool filter to match the same span and excludes compiler annotations", () => {
  const rows = [{ ...recordings[0]!, input: { note: "private-fixture" } }, ...recordings.slice(1)];
  const find = (query: string, tool = "") => findTraces(rows, { ...defaultFilters, query, tool });
  expect(find("private-fixture")).toEqual([]);
  expect(
    find("  " + first.executionId.toUpperCase() + "   QUOTE_STAY  ", "website_quote_stay")[0]?.spans,
  ).toEqual(first.spans.filter((s) => s.kind === "tool" && s.name === "website_quote_stay"));
  expect(find("freeRooms", "website_quote_stay")).toHaveLength(0);
  expect(find("totalCents", "website_search_rooms")).toHaveLength(0);
  expect(find(first.executionId)[0]?.spans).toEqual(first.spans);
  expect(findTraces(rows, { ...defaultFilters, sort: "slow" }).map((r) => r.record.trace.durationMs)).toEqual(
    recordings.map((r) => r.trace.durationMs).sort((a, b) => b - a),
  );
});

it("handles a spanless turn, consent filters, and no usage without inferring counts", () => {
  const trace = traceSchema.parse({
    ...first,
    origin: tours,
    status: "error",
    spans: [],
    modelCallCount: 0,
    consent: [{ origin: tours, kind: "network", decision: "decline", atMs: 0 }],
  });
  const rows = [{ trace, source: "Imported" }, recordings[1]!];
  expect(
    findTraces(rows, {
      ...defaultFilters,
      query: "decline",
      consent: "any",
      source: "Imported",
      site: tours,
      status: "error",
    }),
  ).toEqual([{ record: rows[0], spans: [] }]);
  expect(findTraces(rows, { ...defaultFilters, consent: "none" })).toHaveLength(1);
  expect(reportedTokens(trace)).toBeUndefined();
  const diff = compareTraces(trace, second);
  expect(diff.spans.every((s) => s.state === "Added")).toBe(true);
  expect(diff.consent).toContainEqual({ path: "[0].decision", before: "decline", after: undefined });
  expect(diff.tokenDelta).toBeUndefined();
});

it("aligns repeated calls by occurrence independently of IDs and separates latency from field changes", () => {
  const diff = compareTraces(first, second);
  const models = diff.spans.filter((s) => s.name === "model_call");
  expect(models.map((s) => s.occurrence)).toEqual([1, 2, 3]);
  expect(models.every((s) => s.state === "Matched" && s.a!.id !== s.b!.id)).toBe(true);
  expect(diff.durationDeltaMs).toBe(second.durationMs - first.durationMs);
  expect(diff.spans.find((s) => s.name === "website_quote_stay")?.fields.map((f) => f.path)).toContain(
    "quote.args.checkIn",
  );
  expect(() => compareTraces(first, first)).toThrow("distinct");
});

it("distinguishes changed origin, missing usage, reordered spans and removed calls", () => {
  const t = structuredClone(first);
  t.executionId = crypto.randomUUID();
  const model = t.spans.find((s) => s.kind === "model_call")!;
  delete model.usage;
  t.spans = t.spans.filter((s) => s.kind !== "tool" || s.name !== "website_search_rooms");
  const agent = t.spans.find((s) => s.kind === "agent")!;
  agent.origin = tours;
  const diff = compareTraces(first, traceSchema.parse(t));
  expect(diff.spans.filter((s) => s.name === "agent").map((s) => s.state)).toEqual(["Removed", "Added"]);
  expect(diff.spans.find((s) => s.name === "website_search_rooms")?.state).toBe("Removed");
  expect(
    diff.spans.find((s) => s.name === "model_call")?.fields.some((f) => f.path === "usage.total_tokens"),
  ).toBe(true);
  expect(diff.tokenDelta).toBeUndefined();
  expect(reportedTokens(t)).toBeUndefined();
});
