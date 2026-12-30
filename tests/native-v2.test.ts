import { test, expect } from "vitest";
import { normalizeRecording } from "../dashboard/normalize";
import { compileProgram } from "../packages/schema-compiler";
import { demoCatalog } from "../packages/schema-compiler/catalog";
import { recordings } from "../dashboard/model";
test("bundled native receipts compile with v2", async () => {
  const evidence = recordings.map(r => normalizeRecording(r, r.input));
  const program = await compileProgram(evidence.slice(0, -1), evidence.slice(-1), demoCatalog);
  expect(program.version).toBe(2);
});
