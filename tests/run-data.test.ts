import { expect, test } from "vitest";
import { checkInputs, changePresets, compareRuns, hasInputs } from "../dashboard/run-data";
import { original, reference, recordings } from "../dashboard/model";
import { normalizeRecording } from "../dashboard/normalize";
import { compileProgram } from "../packages/schema-compiler";
import { demoCatalog } from "../packages/schema-compiler/catalog";
import { pizzaExamples } from "../examples/pizza-training";

test("presets accept only validated task data and no permissions", () => {
  const input = { arrival: "2035-08-19", nights: 2, party: 3 };
  const add = { id: crypto.randomUUID(), name: " Weekend ", input };
  const saved = changePresets(original, [], { add });
  expect(saved[0]!.name).toBe("Weekend");
  expect(checkInputs(original, input)).toEqual(["2035-08-19", "2", "3"]);
  for (const invalid of [
    { ...input, nights: 15 },
    { ...input, party: 5 },
    { ...input, grants: true },
  ]) {
    expect(() => changePresets(original, [], { add: { ...add, input: invalid } })).toThrow();
  }
  expect(() => changePresets(original, [{ ...add, approved: [0] }])).toThrow();
  expect(() => changePresets(original, saved, { add: { ...add, name: "weekend" } })).toThrow(/already/);
  expect(changePresets(original, saved, { remove: add.id })).toEqual([]);
});

test("v2 preflight rejects invalid shapes and bounds without calling a site", async () => {
  const rows = recordings.map((r) => normalizeRecording(r, r.input));
  const workflow = await compileProgram(rows.slice(0, -1), rows.slice(-1), demoCatalog);
  const saved = { ...original, workflow };
  expect(hasInputs(saved)).toBe(true);
  const input = rows.at(-1)!.input as Record<string, unknown>;
  expect(checkInputs(saved, input)).toEqual([]);
  for (const invalid of [
    null,
    {},
    { ...input, nights: 20 },
    { ...input, approved: true },
    { ...input, nights: -2 },
  ]) {
    expect(() => checkInputs(saved, invalid)).toThrow();
  }
  const menu = pizzaExamples();
  const pizza = { ...original, workflow: await compileProgram(menu.slice(0, 4), menu.slice(4), demoCatalog) };
  expect(hasInputs(pizza)).toBe(false);
  expect(checkInputs(pizza, {})).toEqual([]);
});

test("comparison preserves JSON types, array positions and absent outputs", () => {
  const [a, b] = [reference[0]!, reference[1]!];
  const left = {
    ...a,
    input: { stay: { days: 2, party: [1, 2] } },
    report: { ...a.report, schemaOutput: { cost: 0, notes: null } },
  };
  const right = {
    ...b,
    input: { stay: { party: [1, 4], days: 2 } },
    report: { ...b.report, schemaOutput: { cost: "0" } },
  };
  const diff = compareRuns(left, right);
  expect(diff.inputs).toEqual([{ path: "stay.party[1]", before: 2, after: 4 }]);
  expect(diff.outputs).toEqual([
    { path: "cost", before: 0, after: "0" },
    { path: "notes", before: null, after: undefined },
  ]);
  expect(diff.latencyMs).toBe(b.report.durationMs - a.report.durationMs);
  expect(() => compareRuns(left, left)).toThrow(/distinct/);
});
