import { expect, test } from "vitest";
import { compareWorkflows, defaultFilters, describeWorkflow, findWorkflows } from "../dashboard/library-data";
import { original, type Saved } from "../dashboard/model";
import { compileProgram } from "../packages/schema-compiler";
import { demoCatalog } from "../packages/schema-compiler/catalog";
import { pizzaExamples } from "../examples/pizza-training";

const saved: Saved = {
  ...original,
  id: crypto.randomUUID(),
  at: 1,
  sampleInput: { secret: "hidden-example" },
};
const tours: Saved = {
  ...saved,
  name: "Departure search",
  id: crypto.randomUUID(),
  at: 2,
  workflow: {
    version: 2,
    steps: [
      {
        op: "call",
        tool: "website_find_departures",
        args: {
          date: { source: "offset", date: ["trip", "start"], days: ["trip", "length"] },
          adults: { source: "input", path: ["trip", "adults"] },
        },
      },
    ],
    output: { kind: "call", index: 0 },
  },
};
const entries = [original, saved, tours].map(describeWorkflow);
const stars = new Set([saved.id]);

test("library combines case-insensitive terms with metadata, source and favorite filters", () => {
  expect(entries[0]?.inputs).toEqual(["arrival", "nights", "party"]);
  expect(entries[2]?.inputs).toEqual(["trip.start", "trip.length", "trip.adults"]);
  expect(
    findWorkflows(
      entries,
      { ...defaultFilters, query: "  PRICE quote_STAY   arrival", favorites: true },
      stars,
    ),
  ).toEqual([entries[1]]);
  expect(
    findWorkflows(
      entries,
      {
        ...defaultFilters,
        site: "Harbor Tours",
        query: "departures trip.start",
        version: "2",
        inputs: "required",
      },
      stars,
    ),
  ).toEqual([entries[2]]);
  expect(findWorkflows(entries, { ...defaultFilters, source: "Bundled", version: "2" }, stars)).toEqual([]);
  expect(findWorkflows(entries, { ...defaultFilters, query: saved.id }, stars)).toEqual([entries[1]]);
  expect(findWorkflows(entries, { ...defaultFilters, query: "hidden-example" }, stars)).toEqual([]);
});
test("sorts without mutating library order and keeps duplicate names separate", () => {
  expect(findWorkflows(entries, defaultFilters, stars)).toEqual([entries[2], entries[1], entries[0]]);
  expect(findWorkflows(entries, { ...defaultFilters, sort: "favorites" }, stars)).toEqual([
    entries[1],
    entries[2],
    entries[0],
  ]);
  expect(entries[0]?.item.id).toBe(original.id);
});
test("detects a parameterless compiled Pizza read and avoids assigning unknown tools to a site", async () => {
  const menu = pizzaExamples();
  const workflow = await compileProgram(menu.slice(0, 4), menu.slice(4), demoCatalog);
  const pizza = describeWorkflow({ ...saved, workflow });
  expect(pizza.site).toBe("Little Oven Pizza");
  expect(findWorkflows([...entries, pizza], { ...defaultFilters, inputs: "none" }, stars)).toEqual([pizza]);
  const unknown = describeWorkflow({
    ...saved,
    workflow: {
      version: 2,
      steps: [{ op: "call", tool: "toString", args: {} }],
      output: { kind: "call", index: 0 },
    },
  });
  expect(unknown.site).toBe("Unrecognized");
  expect(unknown.origins).toEqual([]);
});
test("compares program definitions independently of metadata, without sample values", () => {
  const report = compareWorkflows(original, saved);
  expect(report.difference).toEqual([]);
  expect(report.workflowB).not.toHaveProperty("sampleInput");
  expect(() => compareWorkflows(saved, saved)).toThrow("distinct");
  const diff = compareWorkflows(saved, tours).difference;
  expect(diff).toContainEqual({ path: "version", kind: "modified", before: 1, after: 2 });
  expect(diff).toContainEqual(expect.objectContaining({ path: "origin", kind: "removed" }));
  expect(diff).toContainEqual(expect.objectContaining({ path: "output.kind", kind: "added", after: "call" }));
  expect(compareWorkflows(tours, saved).difference).toContainEqual(
    expect.objectContaining({ path: "output.kind", kind: "removed" }),
  );
});
