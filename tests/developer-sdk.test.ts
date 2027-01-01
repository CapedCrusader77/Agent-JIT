import { expect, test, vi } from "vitest";
import { z } from "zod";
import { createDeveloperSdk, defineRead } from "../packages/developer-sdk";
import { describeCatalog } from "../packages/governance";
import type { Program } from "../packages/schema-compiler";

test("SDK uses reviewed snapshots and checks permission before invoking typed handlers", async () => {
  const execute = vi.fn(async ({ sku }: { sku: string }) => ({ sku, count: 3 }));
  const inventory = defineRead({ origin: "local:stock", version: "1", args: z.strictObject({ sku: z.string() }),
    result: z.strictObject({ sku: z.string(), count: z.int() }), execute });
  const other = defineRead({ origin: "local:other", version: "1", args: z.strictObject({}),
    result: z.strictObject({ ok: z.boolean() }), async execute() { return { ok: true }; } });
  const reviewed = describeCatalog({
    inventory: { ...inventory, effect: "read" }, other: { ...other, effect: "read" },
  }, { inventory: "1", other: "1" });
  const sdk = createDeveloperSdk({ inventory, other }, reviewed, async () => true);
  const program: Program = { version: 2, steps: [sdk.call("inventory", { sku: { source: "input", path: ["sku"] } })],
    output: { kind: "call", index: 0 } };
  if (false) {
    // @ts-expect-error Unknown tool names are rejected by the SDK.
    sdk.call("missing", {});
    // @ts-expect-error Required argument keys are checked.
    sdk.call("inventory", {});
  }
  const seal = await sdk.seal(program);
  expect(await sdk.run(program, { sku: "A" }, seal)).toEqual({ sku: "A", count: 3 });
  inventory.version = "2";
  await expect(sdk.run(program, { sku: "A" }, seal)).rejects.toThrow("Contract drift");
  expect(execute).toHaveBeenCalledTimes(1);
  const denied = createDeveloperSdk({ inventory, other }, reviewed, async () => false);
  await expect(denied.run(program, { sku: "A" }, seal)).rejects.toThrow("Permission declined");
  expect(execute).toHaveBeenCalledTimes(1);
});
