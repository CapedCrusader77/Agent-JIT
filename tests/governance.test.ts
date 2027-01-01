import { describe, expect, test, vi } from "vitest";
import { z } from "zod";
import { checkProperty } from "../packages/security-testing";
import { type Catalog, type Program } from "../packages/schema-compiler";
import { bindReview, canonical, describeCatalog, detectDrift, fingerprint, promotionGate, revalidate,
  runReviewedProgram, sealProgram, shadowCompare } from "../packages/governance";

const catalog: Catalog = {
  lookup: { origin: "local:stock", effect: "read", args: z.strictObject({ n: z.int().min(0).max(100) }),
    result: z.strictObject({ n: z.int().min(0).max(100) }) },
};
const reviewed = describeCatalog(catalog, { lookup: "1" });
const program: Program = { version: 2, steps: [{ op: "call", tool: "lookup",
  args: { n: { source: "input", path: ["n"] } } }], output: { kind: "call", index: 0 } };
const live = (tool: string) => reviewed[tool];
const permit = async () => true;
const dispatch = async (_tool: string, args: unknown) => args;

describe("reviewed execution", () => {
  test("canonical identities ignore object ordering but reject unsafe or oversized data", async () => {
    expect(await fingerprint({ b: 2, a: 1 })).toBe(await fingerprint({ a: 1, b: 2 }));
    let deep: unknown = 1;
    for (let i = 0; i < 40; i++) deep = { deep };
    expect(() => canonical(deep)).toThrow();
    expect(() => canonical({ get secret() { throw new Error("getter executed"); } })).toThrow("Invalid JSON property");
    expect(() => canonical({ value: Infinity })).toThrow();
    expect(() => canonical("x".repeat(1000001))).toThrow();
  });

  test("drift introduced during consent blocks native dispatch", async () => {
    const seal = await sealProgram(program, reviewed);
    let changed = false;
    const send = vi.fn(dispatch);
    const permission = async () => { changed = true; return true; };
    const descriptor = (tool: string) => changed ? { ...reviewed[tool]!, version: "2" } : reviewed[tool];
    await expect(runReviewedProgram(program, { n: 1 }, catalog, reviewed, descriptor, permission, send, seal))
      .rejects.toThrow("Contract drift");
    expect(send).not.toHaveBeenCalled();
    expect((await detectDrift("lookup", reviewed, () => undefined)).state).toBe("missing");
  });

  test("old seals cannot authorize updated contracts or changed programs", async () => {
    const seal = await sealProgram(program, reviewed);
    const updated = describeCatalog(catalog, { lookup: "2" });
    const send = vi.fn(dispatch);
    await expect(runReviewedProgram(program, { n: 1 }, catalog, updated, t => updated[t], permit, send, seal))
      .rejects.toThrow("review required");
    const altered: Program = { ...program, output: { kind: "call", index: 1 } };
    await expect(runReviewedProgram(altered, { n: 1 }, catalog, reviewed, live, permit, send, seal)).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
  });

  test("denied permissions and non-read contracts never dispatch", async () => {
    const seal = await sealProgram(program, reviewed);
    const send = vi.fn(dispatch);
    await expect(runReviewedProgram(program, { n: 1 }, catalog, reviewed, live, async () => false, send, seal))
      .rejects.toThrow("Permission declined");
    const write = { ...reviewed, lookup: { ...reviewed.lookup!, effect: "write" as const } };
    await expect(sealProgram(program, write)).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
  });

  test("revalidation uses fresh reads, exact expectations and expiry", async () => {
    const evidence = await bindReview(program, reviewed, [{ id: "a", input: { n: 3 }, expected: { n: 3 } }], 100);
    const send = vi.fn(dispatch);
    const check = (e: typeof evidence | undefined, now: number) =>
      revalidate(program, e, catalog, reviewed, live, permit, send, { now, maxAgeMs: 10 });
    expect((await check(undefined, 105)).state).toBe("missing");
    expect((await check(evidence, 111)).state).toBe("stale");
    expect(send).not.toHaveBeenCalled();
    expect((await check(evidence, 105)).state).toBe("valid");
    expect(send).toHaveBeenCalledTimes(1);
    const wrong = { ...evidence, cases: [{ id: "a", input: { n: 3 }, expected: { n: 4 } }] };
    expect((await check(wrong, 105)).state).toBe("failed");
  });

  test("shadow requests both permissions and gate never activates a program", async () => {
    const seal = await sealProgram(program, reviewed);
    const permission = vi.fn(permit);
    const options = { baseline: program, candidate: program, input: { n: 1 }, catalog, reviewed,
      live, permit: permission, dispatch, baselineSeal: seal, candidateSeal: seal };
    const first = await shadowCompare(options);
    expect(permission).toHaveBeenCalledTimes(2);
    expect(first.match).toBe(true);
    expect(promotionGate([first, first], 2, true).eligible).toBe(false);
    expect(promotionGate([first], 1, false).eligible).toBe(false);
    const second = await shadowCompare({ ...options, input: { n: 2 } });
    expect(promotionGate([first, second], 2, true).eligible).toBe(true);
    let calls = 0;
    await expect(shadowCompare({ ...options, permit: async () => ++calls === 1 })).rejects.toThrow("Permission declined");
    const send = vi.fn(dispatch);
    await expect(shadowCompare({ ...options, dispatch: send, candidateSeal: { ...seal, contractsFingerprint: "0".repeat(64) } }))
      .rejects.toThrow("review required");
    expect(send).not.toHaveBeenCalled();
  });

  test("review evidence and seals capture inputs before asynchronous hashing", async () => {
    const mutable = structuredClone(program), contracts = structuredClone(reviewed);
    const cases = [{ id: "a", input: { n: 1 }, expected: { n: 1 } }];
    const pending = bindReview(mutable, contracts, cases, 100);
    mutable.output = { kind: "call", index: 1 };
    contracts.lookup!.version = "2";
    cases[0]!.expected.n = 99;
    const result = await pending;
    expect(result.programFingerprint).toBe((await sealProgram(program, reviewed)).programFingerprint);
    expect(result.contractsFingerprint).toBe((await sealProgram(program, reviewed)).contractsFingerprint);
    expect(result.cases[0]!.expected).toEqual({ n: 1 });
  });

  test("revalidation rejects invalid clocks and snapshots evidence before consent", async () => {
    const evidence = await bindReview(program, reviewed, [{ id: "a", input: { n: 3 }, expected: { n: 4 } }], 100);
    const send = vi.fn(dispatch);
    expect((await revalidate(program, evidence, catalog, reviewed, live, permit, send, { now: NaN, maxAgeMs: 10 })).state).toBe("stale");
    expect(send).not.toHaveBeenCalled();
    const permission = async () => { evidence.cases[0]!.expected = { n: 3 }; return true; };
    expect((await revalidate(program, evidence, catalog, reviewed, live, permission, send, { now: 105, maxAgeMs: 10 })).state).toBe("failed");
    expect((await revalidate(program, { ...evidence, cases: null } as any, catalog, reviewed, live, permit, send,
      { now: 105, maxAgeMs: 10 })).state).toBe("failed");
  });
});

test("seeded adversarial inputs never dispatch out-of-range values or denied reads", async () => {
  const seal = await sealProgram(program, reviewed);
  const result = await checkProperty({
    seed: 0x51a7e, cases: 150,
    generate: random => ({ n: Math.floor(random() * 301) - 100, allowed: random() > 0.25 }),
    async property({ n, allowed }) {
      const send = vi.fn(dispatch);
      const run = runReviewedProgram(program, { n }, catalog, reviewed, live, async () => allowed, send, seal);
      if (allowed && n >= 0 && n <= 100) {
        expect(await run).toEqual({ n });
        expect(send).toHaveBeenCalledTimes(1);
      } else {
        await expect(run).rejects.toThrow();
        expect(send).not.toHaveBeenCalled();
      }
    },
  });
  expect(result).toEqual({ ok: true, seed: 0x51a7e, cases: 150 });
});

test("seeded hostile programs cannot introduce unreviewed calls", async () => {
  const seal = await sealProgram(program, reviewed);
  const result = await checkProperty({
    seed: 1234, cases: 80,
    generate: random => ["write", "constructor", "__proto__", "unknown"][Math.floor(random() * 4)]!,
    async property(tool) {
      const send = vi.fn(dispatch);
      const hostile = { ...program, steps: [{ op: "call", tool, args: { n: { source: "input", path: ["n"] } } }] } as Program;
      await expect(runReviewedProgram(hostile, { n: 2 }, catalog, reviewed, live, permit, send, seal)).rejects.toThrow();
      expect(send).not.toHaveBeenCalled();
    },
  });
  expect(result).toEqual({ ok: true, seed: 1234, cases: 80 });
});
