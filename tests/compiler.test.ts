import { describe, expect, it, vi } from "vitest";
import { compileWorkflow, type Example } from "../packages/compiler";
import { runWorkflow, type Reader } from "../packages/runtime";
import { executeWorkflow, type Host } from "../packages/runtime/session";
import { exportWorkflow, importWorkflow } from "../packages/workflow-ir";
import {
  guesthouse, searchRef, quoteRef, traceSchema, type Search, type Quote,
} from "../packages/trace-recorder/schema";

// Synthetic contracts for adversarial tests. runtime.spec.ts separately
// compiles actual TraceBus exports and runs the starter actions in Chrome.
const ids = ["harbor-view", "lantern", "garden", "net-loft"] as const;
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const date = (n: number) => new Date(Date.UTC(2030, 0, n + 1)).toISOString().slice(0, 10);
const task = (i: number) => ({ stay: [date(i * 5), date(i * 5 + 3)], people: 1 + i % 2 });
const stay = (i: number) => ({ checkIn: date(i * 5), checkOut: date(i * 5 + 3), guests: 1 + i % 2 });
const prices = (i: number) => ids.map((_, k) => 123456 + i * 41 + k * 500);
function search(args: Search["args"], cents: number[]): Search {
  return {
    action: searchRef, toolSchemaVersion: "tidewhistle.search_rooms/v1", args,
    result: { ok: true, freeRooms: cents.map((amount, i) => ({
      roomId: ids[i]!, sleeps: [2, 3, 2, 4][i]!,
      price: "3 nights: " + usd.format(amount / 100) + " with the cleaning fee and tourist tax",
    })) },
  };
}
function quote(args: Quote["args"], totalCents: number): Quote {
  return { action: quoteRef, toolSchemaVersion: "tidewhistle.quote_stay/v1", args, result: { ok: true, totalCents } };
}

function sample(i: number, chosen: number | null, mode: "min" | "max" = "min"): Example {
  const args = stay(i);
  const cents = prices(i);
  const agent = { id: "s1", parent: "s0", kind: "agent", origin: guesthouse, startMs: 0, durationMs: 10, status: "ok" };
  const base = { parent: "s1", origin: guesthouse, durationMs: 1, status: "ok" };
  const model = (n: number) => ({ ...base, id: "s" + n, startMs: n, kind: "model_call", mock: true });
  const tool = { ...base, kind: "tool", outcome: "returned" };
  const more = [];
  if (chosen !== null) {
    cents[chosen] = (mode === "min" ? 25900 : 255000) + i;
    const receipt = quote({ ...args, roomId: ids[chosen]! }, cents[chosen]!);
    more.push({ ...tool, id: "s5", startMs: 5, name: "website_quote_stay", quote: receipt }, model(6));
  }
  const first = { ...tool, id: "s3", startMs: 3, name: "website_search_rooms", search: search(args, cents) };
  return { input: task(i), trace: traceSchema.parse({
    version: 1, executionId: crypto.randomUUID(), runId: "s0", origin: guesthouse, startedAt: Date.now(),
    durationMs: 10, status: "ok", modelCallCount: more.length ? 3 : 2, consent: [],
    spans: [agent, model(2), first, model(4), ...more],
  }) };
}
function train() { return [sample(0, 1), sample(1, 2)]; }
function compile() { return compileWorkflow(train(), [sample(2, 0)]); }

describe("inference and validation", () => {
  it("infers nested parameters and the price dependency, checking 30 unseen labeled traces", async () => {
    const heldOut = Array.from({ length: 30 }, (_, i) => sample(i + 2, i % 4));
    const { workflow, graph, validation } = await compileWorkflow(train(), heldOut);
    expect(validation).toEqual({ trainingCount: 2, heldOutCount: 30, heldOutToolCalls: 60 });
    expect(workflow.steps.map(s => s.op)).toEqual(["TOOL_CALL", "ARG_MIN", "GET_FIELD", "TOOL_CALL", "RETURN"]);
    expect(workflow.steps[0].args.checkOut).toEqual({ source: "input", path: ["stay", 1] });
    expect(graph.edges).toContainEqual({ from: "search", to: "choice", field: "freeRooms[].priceCents" });
    expect(graph.edges).toContainEqual({ from: "room", to: "quote", field: "roomId" });
    const order = graph.nodes.map(n => n.id);
    for (const e of graph.edges) {
      expect(order).toContain(e.from);
      expect(order.indexOf(e.from)).toBeLessThan(order.indexOf(e.to));
    }
    const json = exportWorkflow(workflow);
    expect(importWorkflow(json)).toEqual(workflow);
    for (const value of [...ids, "2030-", "totalCents", "executionId"]) expect(json).not.toContain(value);
    expect((await compileWorkflow(train(), [sample(50, 3)])).workflow).toEqual(workflow);
  });

  it("learns a different rule when the observations favor maximum price", async () => {
    const max = (i: number) => sample(i, i % 4, "max");
    const { workflow } = await compileWorkflow([max(1), max(2)], [max(3)]);
    expect(workflow.steps[1]).toMatchObject({ op: "ARG_MAX", by: "priceCents" });
  });

  it("rejects a price rule when maximum capacity explains every choice too", async () => {
    const ambiguous = train();
    for (const item of ambiguous) {
      const tool = item.trace.spans[2]!;
      const followUp = item.trace.spans[4]!;
      if (tool.kind !== "tool" || !tool.search?.result.ok || followUp.kind !== "tool" || !followUp.quote)
        throw new Error("Missing test receipts");
      for (const room of tool.search.result.freeRooms)
        room.sleeps = room.roomId === followUp.quote.args.roomId ? 4 : 2;
    }
    await expect(compileWorkflow(ambiguous, [sample(2, 0)])).rejects.toThrow(/Ambiguous inference/);
  });

  it("rejects a duration that could just be a constant instead of a parameter", async () => {
    const examples = train().map((e, i) => ({
      ...e, input: { arrival: date(i * 5), nights: 3, party: 1 + i },
    }));
    await expect(compileWorkflow(examples, [sample(2, 0)])).rejects.toThrow(/Ambiguous constant date offset/);
  });

  it("infers search alone and a constant only when omitted from the task", async () => {
    const single = (i: number) => ({ ...sample(i, null), input: { dates: task(i).stay } });
    const { workflow } = await compileWorkflow([single(0), single(2)], [single(4)]);
    expect(workflow.steps).toHaveLength(2);
    expect(workflow.steps[0].args.guests).toEqual({ source: "constant", value: 1 });
    const reader: Reader = async (_, args) => search(args, prices(20));
    expect(await runWorkflow(workflow, single(20).input, reader)).toEqual(search(stay(20), prices(20)));
    await expect(compileWorkflow([sample(0, null), sample(2, null)], [sample(4, null)])).rejects.toThrow(/Ambiguous/);
  });

  it("does not resolve underdetermined inputs or constant choices with test-set knowledge", async () => {
    const copies = train().map((e, i) => ({ ...e, input: { ...task(i), duplicate: task(i).people } }));
    await expect(compileWorkflow(copies, [sample(2, 0)])).rejects.toThrow(/Ambiguous/);
    await expect(compileWorkflow([sample(0, 1), sample(1, 1)], [sample(2, 0)])).rejects.toThrow(/Ambiguous/);
    await expect(compileWorkflow([sample(0, 0)], [sample(2, 0)])).rejects.toThrow(/two training/);
    await expect(compileWorkflow(train(), [])).rejects.toThrow(/holdout/);
    await expect(compileWorkflow(train(), [sample(0, 3)])).rejects.toThrow(/Duplicate/);
  });

  it("rejects held-out counterexamples, including the wrong selection and changed argument mapping", async () => {
    await expect(compileWorkflow(train(), [sample(2, 0), sample(3, 3, "max")])).rejects.toThrow(/Held-out example 2/);
    await expect(compileWorkflow(train(), [{ ...sample(3, 3), input: task(9) }])).rejects.toThrow(/Predicted tool/);
    await expect(compileWorkflow(train(), [sample(3, null)])).rejects.toThrow(/Held-out/);
  });

  it("rejects failed, consent-bearing, concurrent and unreviewed traces", async () => {
    const a = sample(0, 1);
    const check = () => compileWorkflow([a, sample(1, 2)], [sample(2, 3)]);
    a.trace.status = "error";
    await expect(check()).rejects.toThrow(/successful/);
    a.trace.status = "ok";
    a.trace.consent.push({ kind: "action", decision: "allow", origin: guesthouse, atMs: 4 });
    await expect(check()).rejects.toThrow(/consent/);
    a.trace.consent = [];
    a.trace.spans[4]!.startMs = 3;
    await expect(check()).rejects.toThrow(/subsequent/);
    a.trace.spans[4]!.startMs = 5;
    Object.assign(a.trace.spans[4]!, { name: "website_place_booking", quote: undefined });
    await expect(check()).rejects.toThrow(/quote/);
  });
});

describe("fresh execution", () => {
  it("uses the new arguments and fresh room prices, even when the same input is repeated", async () => {
    const { workflow } = await compile();
    const cents = prices(33);
    const reader = vi.fn<Reader>(async (name, args) => {
      if (name === "website_search_rooms") return search(args, cents);
      if (!("roomId" in args)) throw new Error("Missing room");
      return quote(args, cents[ids.indexOf(args.roomId)]!);
    });
    for (const winner of [3, 0]) {
      cents[winner] = 12000 + winner;
      const output = await runWorkflow(workflow, task(33), reader);
      const expected = { ...stay(33), roomId: ids[winner]! };
      expect(reader).toHaveBeenLastCalledWith("website_quote_stay", expected);
      expect(output).toEqual(quote(expected, cents[winner]!));
    }
    expect(reader).toHaveBeenCalledTimes(4);
  });

  it("blocks altered IR, unsafe paths and invalid inputs before dispatch", async () => {
    const { workflow } = await compile();
    const reader = vi.fn<Reader>();
    const json = exportWorkflow(workflow);
    for (const [from, to] of [
      ["ARG_MIN", "EVAL"], ["roomIdFrom\":\"room", "roomIdFrom\":\"quote"],
      ["website_search_rooms", "website_place_booking"], ["people", "__proto__"],
      ["127.0.0.1", "attacker.example"], ["search_rooms/v1", "search_rooms/v2"],
    ] as const) expect(() => importWorkflow(json.replace(from, to))).toThrow();
    await expect(runWorkflow({ ...workflow, script: "x" }, task(9), reader)).rejects.toThrow();
    await expect(runWorkflow(workflow, { ...task(9), other: 1 }, reader)).rejects.toThrow(/unused/);
    await expect(runWorkflow(workflow, { ...task(9), people: 10 }, reader)).rejects.toThrow(/limits/);
    await expect(runWorkflow(workflow, { people: 2 }, reader)).rejects.toThrow(/Missing/);
    expect(reader).not.toHaveBeenCalled();
  });

  it("stops on tied, empty, malformed and stale results without retrying", async () => {
    const { workflow } = await compile();
    for (const cents of [[], [500, 500]]) {
      const reader = vi.fn<Reader>(async () => search(stay(11), cents));
      await expect(runWorkflow(workflow, task(11), reader)).rejects.toThrow(/empty|Ambiguous/);
      expect(reader).toHaveBeenCalledOnce();
    }
    const malicious = { ...search(stay(11), prices(11)), nextAction: "book" };
    await expect(runWorkflow(workflow, task(11), async () => malicious)).rejects.toThrow();
    await expect(runWorkflow(workflow, task(11), async () => search(stay(8), prices(8)))).rejects.toThrow(/mismatch/);
    const stale = vi.fn<Reader>(async (_, args) => "roomId" in args ? quote(args, 100) : search(args, prices(11)));
    await expect(runWorkflow(workflow, task(11), stale)).rejects.toThrow(/price changed/);
    expect(stale).toHaveBeenCalledTimes(2);
  });
});

describe("runtime controls", () => {
  function localHost(): Host {
    return {
      trace: new EventTarget(),
      reader: () => async (_, args) => "roomId" in args ? quote(args, prices(33)[0]!) : search(args, prices(33)),
      prepare: vi.fn(async () => "filled" as const),
      help: vi.fn(async () => ({ status: "unavailable" as const })),
    };
  }

  it("does not invoke any capability on invalid IR or an already cancelled run", async () => {
    const { workflow } = await compile();
    const host = localHost();
    const reader = vi.spyOn(host, "reader");
    const options = { prepareForm: true, offerFallback: true };
    expect((await executeWorkflow({ ...workflow, code: "x" }, task(33), host, options)).status).toBe("blocked");
    const cancelled = await executeWorkflow(workflow, task(33), host, { ...options, signal: AbortSignal.abort() });
    expect(cancelled.status).toBe("cancelled");
    expect(reader).not.toHaveBeenCalled();
    expect(host.prepare).not.toHaveBeenCalled();
    expect(host.help).not.toHaveBeenCalled();
  });

  it("drops late reads after timeout and blocks overlapping execution", async () => {
    const { workflow } = await compile();
    const host = localHost();
    let release!: (receipt: Search) => void;
    const pending = new Promise<Search>(resolve => { release = resolve; });
    const reader = vi.fn<Reader>(() => pending);
    host.reader = () => reader;
    const run = executeWorkflow(workflow, task(33), host, { timeoutMs: 25, offerFallback: true, prepareForm: true });
    expect((await executeWorkflow(workflow, task(33), host)).status).toBe("blocked");
    expect((await run).status).toBe("timeout");
    release(search(stay(33), prices(33)));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(reader).toHaveBeenCalledOnce();
    expect(host.prepare).not.toHaveBeenCalled();
    expect(host.help).not.toHaveBeenCalled();
  });

  it("stops after cancellation between reads, even if the action ignores the signal", async () => {
    const { workflow } = await compile();
    const controller = new AbortController();
    const host = localHost();
    const reader = vi.fn<Reader>(async () => {
      controller.abort();
      return search(stay(33), prices(33));
    });
    host.reader = () => reader;
    const result = await executeWorkflow(workflow, task(33), host, { signal: controller.signal, offerFallback: true });
    expect(result.status).toBe("cancelled");
    expect(reader).toHaveBeenCalledOnce();
    expect(host.help).not.toHaveBeenCalled();
  });

  it.each(["declined", "unknown"] as const)("never retries or falls back after a %s handoff", async status => {
    const { workflow } = await compile();
    const host = localHost();
    host.prepare = vi.fn(async () => status);
    const result = await executeWorkflow(workflow, task(33), host, { prepareForm: true, offerFallback: true });
    expect(result.status).toBe(status);
    expect(host.prepare).toHaveBeenCalledOnce();
    expect(host.help).not.toHaveBeenCalled();
  });

  it("fails closed on unexpected model activity instead of reporting zero", async () => {
    const { workflow } = await compile();
    const host = localHost();
    host.reader = () => async () => {
      host.trace.dispatchEvent(new CustomEvent("event", { detail: { phase: "start", kind: "model_call" } }));
      return search(stay(33), prices(33));
    };
    expect(await executeWorkflow(workflow, task(33), host, { offerFallback: true }))
      .toMatchObject({ status: "blocked", guard: "POLICY", modelCallCount: 1 });
    expect(host.help).not.toHaveBeenCalled();
  });
});
