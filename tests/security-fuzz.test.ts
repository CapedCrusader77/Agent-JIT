import { expect, test } from "vitest";
import { z } from "zod";
import { runProgram, compileProgram, type Catalog, type Program } from "../packages/schema-compiler";
import { checkProperty } from "../packages/security-testing";
import { pizzaExamples } from "../examples/pizza-training";
import { demoCatalog, projectDepartures } from "../packages/schema-compiler/catalog";

const catalog: Catalog = { lookup: { origin: "local:inventory", effect: "read",
  args: z.strictObject({ n: z.int().min(0).max(20) }),
  result: z.strictObject({ rows: z.array(z.strictObject({ id: z.string().min(1), price: z.int().nonnegative() })).max(8) }),
  lists: { rows: { numeric: ["price"], fields: ["id", "price"] } } } };
const program: Program = { version: 2, steps: [
  { op: "call", tool: "lookup", args: { n: { source: "input", path: ["n"] } } },
  { op: "select", call: 0, list: "rows", by: "price", mode: "min" },
], output: { kind: "selection", index: 1, field: "id" } };

test("4,000 seeded cases exercise input, permission, receipt and selection boundaries", async () => {
  const result = await checkProperty({ seed: 0x7ac51, cases: 4000,
    generate(random) {
      const pick = (n: number) => Math.floor(random() * n);
      const n = pick(41) - 10, allowed = pick(4) !== 0, receipt = pick(5), tie = pick(3) === 0;
      return { n, allowed, receipt, tie, price: pick(1000), extra: pick(8) === 0 };
    },
    async property({ n, allowed, receipt, tie, price, extra }) {
      let calls = 0, permitted = 0;
      const input = extra ? { n, surprise: true } : { n };
      const rows = [{ id: "a", price }, { id: "b", price: tie ? price : price + 1 }];
      const response = receipt === 0 ? { rows: [{ id: "a", price: "bad" }] } :
        receipt === 1 ? { rows, unexpected: true } : receipt === 2 ? { rows: [] } : { rows };
      const run = runProgram(program, input, catalog, async () => { permitted++; return allowed; },
        async () => { calls++; return response; });
      const validInput = !extra && n >= 0 && n <= 20;
      if (validInput && allowed && receipt >= 3 && !tie) expect(await run).toBe("a");
      else await expect(run).rejects.toThrow();
      expect(permitted).toBe(validInput ? 1 : 0);
      expect(calls).toBe(validInput && allowed ? 1 : 0);
    },
  });
  expect(result).toEqual({ ok: true, seed: 0x7ac51, cases: 4000 });
}, 30000);

test("seeded malformed native receipts and consented training evidence fail closed", async () => {
  const receipts = await checkProperty({ seed: 98765, cases: 1000,
    generate: random => ({ bad: Math.floor(random() * 4), date: "2035-01-02" }),
    property({ bad, date }) {
      const row = { tourId: "a", time: "09:00", placesLeft: 2, problem: null, price: { total: "$12.00" } };
      const broken = [ { ...row, placesLeft: -1 }, { ...row, price: { total: "free" } },
        { ...row, time: "invalid" }, { ...row, tourId: "" } ][bad]!;
      expect(() => projectDepartures({ ok: true, date, departures: [broken] }, date)).toThrow();
    },
  });
  expect(receipts.ok).toBe(true);
  const examples = pizzaExamples();
  const evidence = await checkProperty({ seed: 123, cases: 100,
    generate: random => Math.floor(random() * examples.length),
    async property(index) {
      const rows = structuredClone(examples);
      rows[index]!.consent = ["declined"];
      await expect(compileProgram(rows.slice(0, 4), rows.slice(4), demoCatalog)).rejects.toThrow();
    },
  });
  expect(evidence.ok).toBe(true);
}, 30000);
