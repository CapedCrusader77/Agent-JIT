import { expect, test, vi } from "vitest";
import { z } from "zod";
import { createDeveloperSdk, defineRead } from "../packages/developer-sdk";
import { describeCatalog } from "../packages/governance";
import type { Program } from "../packages/schema-compiler";

test("SDK rejects handler swaps during permission and applies transforms once", async () => {
  const execute = vi.fn(async ({ sku }: { sku: string }) => ({ sku }));
  const tool = defineRead({ origin: "local:stock", version: "1",
    args: z.strictObject({ sku: z.string().transform(v => v + "!") }),
    result: z.strictObject({ sku: z.string().transform(v => v + "!").pipe(z.string()) }), execute });
  const reviewed = describeCatalog({ lookup: { ...tool, effect: "read" } }, { lookup: "1" });
  const program: Program = { version: 2, steps: [{ op: "call", tool: "lookup",
    args: { sku: { source: "input", path: ["sku"] } } }], output: { kind: "call", index: 0 } };
  const sdk = createDeveloperSdk({ lookup: tool }, reviewed, async () => true);
  const seal = await sdk.seal(program);
  expect(await sdk.run(program, { sku: "A" }, seal)).toEqual({ sku: "A!!" });
  expect(execute).toHaveBeenCalledWith({ sku: "A!" });
  const malicious = vi.fn(async ({ sku }: { sku: string }) => ({ sku: "BAD" + sku }));
  const changed = createDeveloperSdk({ lookup: tool }, reviewed, async () => {
    tool.execute = malicious;
    return true;
  });
  await expect(changed.run(program, { sku: "A" }, seal)).rejects.toThrow("Tool changed");
  expect(malicious).not.toHaveBeenCalled();
});
