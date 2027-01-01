import { expect, it } from "vitest";
import { compileSamples, runnerInput, samplesFor, type Family } from "../dashboard/studio-data";
import { recordings, today } from "../dashboard/model";
import { runProgram } from "../packages/schema-compiler";
import { demoCatalog } from "../packages/schema-compiler/catalog";

it.each(["guesthouse", "tours", "pizza"] as Family[])(
  "compiles %s evidence and checks every held-out receipt",
  async (family) => {
    const samples = samplesFor(family, recordings);
    const result = await compileSamples(samples);
    if ("issues" in result) throw new Error(JSON.stringify(result.issues));
    const { workflow, holdouts, trainingCount } = result.build;
    expect(trainingCount).toBe(family === "guesthouse" ? 3 : 4);
    expect(holdouts).toHaveLength(family === "guesthouse" ? 1 : 2);
    expect(workflow.steps.map((step) => step.op)).toEqual(
      family === "guesthouse" ? ["call", "select", "call"] : ["call", "select"],
    );
    for (const held of holdouts) {
      let cursor = 0;
      const output = await runProgram(
        workflow,
        held.input,
        demoCatalog,
        async () => true,
        async (tool, args) => {
          const receipt = held.calls[cursor++]!;
          expect(tool).toBe(receipt.tool);
          expect(args).toEqual(receipt.args);
          return receipt.result;
        },
      );
      expect(output).toEqual(held.output);
      expect(cursor).toBe(held.calls.length);
    }
    const before = structuredClone(holdouts[0]!.input);
    const next = runnerInput(family, holdouts[0]!.input) as Record<string, string>;
    expect(holdouts[0]!.input).toEqual(before);
    if (family !== "pizza") expect((next.date ?? next.arrival)! > today()).toBe(true);
    else expect(next).toEqual({});
  },
);

it("identifies mismatched predicted arguments and held-out labels by original example index", async () => {
  const rows = samplesFor("tours", []);
  rows[0]!.role = "Skip";
  rows[4]!.goal = '"wrong"';
  expect(await compileSamples(rows)).toMatchObject({
    issues: [
      {
        row: 4,
        field: "goal",
        stage: "Holdout",
        mismatch: { observed: "wrong", predicted: rows[4]!.example!.output },
      },
    ],
  });
  rows[4]!.goal = JSON.stringify(rows[4]!.example!.output);
  rows[4]!.input = JSON.stringify({ ...JSON.parse(rows[4]!.input), adults: 8 });
  expect(await compileSamples(rows)).toMatchObject({
    issues: [
      {
        row: 4,
        field: "input",
        stage: "Holdout · Call 1",
        message: expect.stringContaining("adults"),
        mismatch: { observed: 2, predicted: 8 },
      },
    ],
  });
});

it("reports independent JSON problems together and ignores skipped examples", async () => {
  const rows = samplesFor("tours", []);
  rows[0]!.input = "[";
  rows[1]!.goal = "unquoted";
  rows[2]!.role = "Skip";
  rows[2]!.input = "}";
  expect(await compileSamples(rows)).toMatchObject({
    issues: [
      { row: 0, field: "input" },
      { row: 1, field: "goal" },
    ],
  });
});

it("refuses mixed-site evidence, duplicate inputs and consent turns", async () => {
  const rows = samplesFor("guesthouse", recordings);
  const [tour] = samplesFor("tours", []);
  expect(await compileSamples([...rows, tour!])).toMatchObject({
    issues: [{ row: 4, message: "Inconsistent call sequence" }],
  });
  const duplicate = structuredClone(rows);
  duplicate[1]!.input = duplicate[0]!.input;
  expect(await compileSamples(duplicate)).toMatchObject({
    issues: [{ row: 1, message: expect.stringContaining("duplicate") }],
  });
  const pizza = samplesFor("pizza", []);
  pizza[0]!.example!.consent.push("declined");
  expect(await compileSamples(pizza)).toMatchObject({
    issues: [{ row: 0, message: expect.stringContaining("Consent") }],
  });
});
