import { z } from "zod";
import { defineRead, createDeveloperSdk } from "../packages/developer-sdk";
import reviewed from "./sdk-reviewed.json";
import type { Reviewed } from "../packages/governance";

const inventory = defineRead({
  origin: "local:inventory", version: "1",
  args: z.strictObject({ sku: z.string().min(1).max(40) }),
  result: z.strictObject({ sku: z.string(), available: z.int().nonnegative() }),
  async execute({ sku }) { return { sku, available: sku === "A12" ? 8 : 0 }; },
});

// The checked-in snapshot represents the reviewed contract. The permission
// callback is supplied by the application and is consulted for every read.
const sdk = createDeveloperSdk({ inventory }, reviewed as Reviewed, async (tool, origin) =>
  tool === "inventory" && origin === "local:inventory");
const program = { version: 2 as const, steps: [sdk.call("inventory", {
  sku: { source: "input", path: ["sku"] },
})], output: { kind: "call" as const, index: 0 } };
// Authoring step for this new program. Persist this seal with the reviewed
// program in production and load it unchanged on subsequent runs.
const seal = await sdk.seal(program);
console.log(JSON.stringify(await sdk.run(program, { sku: "A12" }, seal)));
