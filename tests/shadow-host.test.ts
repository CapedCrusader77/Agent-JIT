import { expect, test, vi } from "vitest";
import { z } from "zod";
import { describeCatalog, sealProgram } from "../packages/governance";
import { sealHostBaseline, shadowAgainstHost, type HostBaseline } from "../packages/security-testing/shadow-host";
import type { Catalog, Program } from "../packages/schema-compiler";

const catalog: Catalog = { lookup: { origin: "local:stock", effect: "read",
  args: z.strictObject({ n: z.int() }), result: z.strictObject({ n: z.int() }) } };
const reviewed = describeCatalog(catalog, { lookup: "1" });
const candidate: Program = { version: 2, steps: [{ op: "call", tool: "lookup",
  args: { n: { source: "input", path: ["n"] } } }], output: { kind: "call", index: 0 } };
const baseline: HostBaseline = { id: "existing", version: "1", tools: ["lookup"],
  async run(input, read) { return read("lookup", input); } };

test("host baseline and candidate independently authorize reads", async () => {
  const dispatch = vi.fn(async (_tool: string, args: unknown) => args);
  const permit = vi.fn(async () => true);
  const options = { baseline, baselineSeal: await sealHostBaseline(baseline, reviewed), candidate,
    candidateSeal: await sealProgram(candidate, reviewed), input: { n: 2 }, catalog, reviewed,
    live: (t: string) => reviewed[t], permit, dispatch };
  expect((await shadowAgainstHost(options)).match).toBe(true);
  expect(permit).toHaveBeenCalledTimes(2);
  expect(dispatch).toHaveBeenCalledTimes(2);
  dispatch.mockClear();
  await expect(shadowAgainstHost({ ...options, permit: async () => false })).rejects.toThrow("Permission declined");
  await expect(shadowAgainstHost({ ...options, baseline: { ...baseline, version: "2" } })).rejects.toThrow("review required");
  await expect(shadowAgainstHost({ ...options, baseline: { ...baseline,
    async run(_input, read) { return read("write", {}); } } })).rejects.toThrow("unavailable");
  expect(dispatch).not.toHaveBeenCalled();
});

test("a detached baseline read cannot dispatch after the baseline returns", async () => {
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  let entered!: () => void;
  const checking = new Promise<void>(resolve => { entered = resolve; });
  const detached: HostBaseline = { ...baseline, async run(input, read) {
    void read("lookup", input).catch(() => {});
    await checking;
    setTimeout(release, 0);
    return input;
  } };
  const dispatch = vi.fn(async (_tool: string, args: unknown) => args);
  await expect(shadowAgainstHost({ baseline: detached, baselineSeal: await sealHostBaseline(detached, reviewed),
    candidate, candidateSeal: await sealProgram(candidate, reviewed), input: { n: 2 }, catalog, reviewed,
    live: async tool => { entered(); await waiting; return reviewed[tool]; }, permit: async () => true, dispatch,
  })).rejects.toThrow("pending reads");
  expect(dispatch).not.toHaveBeenCalled();
});

test("an origin changed during live verification cannot redirect an approved read", async () => {
  const local = { lookup: { ...catalog.lookup! } };
  const send = vi.fn(async (_tool: string, args: unknown) => args);
  await expect(shadowAgainstHost({ baseline, baselineSeal: await sealHostBaseline(baseline, reviewed), candidate,
    candidateSeal: await sealProgram(candidate, reviewed), input: { n: 2 }, catalog: local, reviewed,
    live: tool => { local.lookup.origin = "remote:unexpected"; return reviewed[tool]; }, permit: async () => true, dispatch: send,
  })).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
});
