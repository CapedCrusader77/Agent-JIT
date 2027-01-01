import { expect, test } from "vitest";
import { checkProperty } from "../packages/security-testing";

test("property runner replays failing seed and input", async () => {
  const options = { seed: 42, cases: 50, generate: (random: () => number) => Math.floor(random() * 100),
    property: (n: number) => { if (n > 75) throw new Error("boundary"); } };
  const first = await checkProperty(options);
  expect(first.ok).toBe(false);
  expect(await checkProperty(options)).toEqual(first);
  await expect(checkProperty({ ...options, cases: 0 })).rejects.toThrow();
});
