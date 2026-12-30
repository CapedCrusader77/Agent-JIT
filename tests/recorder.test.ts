import { describe, it, expect, vi } from "vitest";
import { TraceBus } from "../.upstream/agentic-web/skills/agentify-website/runtime/trace.js";
import { attachRecorder, exportTrace, importTrace, projectRead, type Engine, type Trace } from "../packages/trace-recorder";
import { guesthouse, tours, MAX_SPANS, quoteRef, searchPriceCents, searchRef } from "../packages/trace-recorder/schema";

const origin = new URL(guesthouse).host;
const secret = "private-input@example.org";
function setup() {
  const bus = new TraceBus();
  const engine: Engine = {
    top: { base: guesthouse, network: { name: "tidewhistle_guesthouse" } },
    trace: bus, actions: { execute: async () => null },
    onConsent: async () => "always", onActionConfirm: async () => false,
  };
  const publish = vi.fn<(value: Trace | null) => void>();
  const begin = () => bus.start("run", { origin, input: secret });
  return { bus, engine, publish, begin };
}

describe("reviewed guesthouse projections", () => {
  const stay = { guests: 2, checkIn: "2027-03-01", checkOut: "2027-03-06" };
  const args = { ...stay, roomId: "garden" };
  const result = { ...args, ok: true, extras: [], total: "$1,012.09", lines: [secret] };

  it("records an exact quote without line items or other raw data and rejects relabeling", async () => {
    const { bus, engine, publish, begin } = setup();
    engine.actions.execute = async (_, __, id) => [{
      action: quoteRef, requestId: id + ":0", status: "succeeded", result,
    }];
    attachRecorder(engine, publish);
    const parent = begin();
    const id = bus.start("tool", { origin, parent, tool: "website_quote_stay", toolKind: "website" });
    const receipts = await engine.actions.execute([{ entry: { ref: quoteRef }, args }], () => true, crypto.randomUUID());
    bus.end(id, { resultPreview: JSON.stringify(receipts![0]).slice(0, 240) });
    bus.end(parent);
    const json = exportTrace(publish.mock.calls[0]![0]!);
    expect(json).not.toContain(secret);
    expect(importTrace(json).spans[0]).toMatchObject({
      outcome: "returned", quote: { action: quoteRef, args, result: { ok: true, totalCents: 101209 } },
    });
    expect(() => importTrace(json.replace("website_quote_stay", "website_search_rooms"))).toThrow();
    expect(() => importTrace(json.replace('"returned"', '"refused"'))).toThrow();
  });

  it("rejects mismatched echoes, extras, foreign actions and noncanonical USD", () => {
    expect(searchPriceCents("5 nights: $1,012.09 with the cleaning fee and tourist tax")).toBe(101209);
    expect(() => searchPriceCents("$1,012.09")).toThrow();
    expect(projectRead(searchRef, stay, { ok: true, freeRooms: [], guests: 1 })).toBeUndefined();
    expect(projectRead(quoteRef, { ...args, extras: ["breakfast"] }, result)).toBeUndefined();
    expect(projectRead(quoteRef + "_other", args, result)).toBeUndefined();
    for (const patch of [
      { guests: 1 }, { roomId: "lantern" }, { checkOut: undefined }, { extras: ["breakfast"] },
      { total: "$1012.09" }, { total: "$1,012.091" }, { total: "€1,012.09" }, { total: secret },
    ]) expect(projectRead(quoteRef, args, { ...result, ...patch })).toBeUndefined();
    expect(projectRead(quoteRef, args, { ok: false, reason: secret })?.result).toEqual({ ok: false });
  });
});

describe("TraceBus adapter", () => {
  it("exports only bounded metadata, including failed turns without raw errors or previews", () => {
    const { bus, engine, publish, begin } = setup();
    attachRecorder(engine, publish);
    const run = begin();
    const agent = bus.start("agent", { origin, parent: run });
    const model = bus.start("model_call", { origin, parent: agent, endpoint: secret });
    bus.update(model, { streamChunk: secret });
    bus.end(model, { usage: { total_tokens: 15, private: secret } });
    const tool = bus.start("tool", { parent: agent, origin, tool: secret, args: { password: secret } });
    bus.fail(tool, secret);
    bus.fail(agent, secret);
    bus.fail(run, secret);
    const trace = publish.mock.calls[0]![0]!;
    const json = exportTrace(trace);
    expect(json).not.toContain(secret);
    expect(importTrace(json)).toEqual(trace);
    expect(trace).toMatchObject({
      status: "error", modelCallCount: 1,
      spans: [{ id: agent }, { usage: { total_tokens: 15 } }, { parent: agent, name: "unrecognized", outcome: "error" }],
    });
    for (const invalid of [
      { ...trace, version: 2 }, { ...trace, apiKey: secret }, { ...trace, modelCallCount: 9 },
      { ...trace, spans: [...trace.spans].reverse() }, { ...trace, spans: [...trace.spans, trace.spans[0]] },
      { ...trace, origin: "https://attacker.invalid" },
    ]) expect(() => importTrace(JSON.stringify(invalid))).toThrow();
    expect(() => importTrace(" ".repeat(524289))).toThrow(/too large/);
  });

  it("keeps decisions intact, does not retry, and detaches cleanly", async () => {
    const { bus, engine, publish, begin } = setup();
    const execute = vi.fn(async () => { throw new Error("unknown outcome"); });
    engine.actions.execute = execute;
    const { onConsent, onActionConfirm } = engine;
    const detach = attachRecorder(engine, publish);
    const id = begin();
    expect(await engine.onConsent({ kind: "network", peerOrigin: new URL(tours).host })).toBe("always");
    expect(await engine.onActionConfirm([{ origin: guesthouse }])).toBe(false);
    await expect(engine.actions.execute([], onActionConfirm, "test")).rejects.toThrow("unknown outcome");
    expect(execute).toHaveBeenCalledTimes(1);
    bus.end(id);
    expect(publish.mock.calls[0]![0]?.consent).toMatchObject([{ decision: "always" }, { decision: "decline" }]);
    detach();
    expect(engine.onActionConfirm).toBe(onActionConfirm);
    expect(engine.onConsent).toBe(onConsent);
    expect(engine.actions.execute).toBe(execute);
    bus.end(begin());
    expect(publish).toHaveBeenCalledOnce();
  });

  it("discards overlapping, incomplete or oversized runs and recovers on the next turn", () => {
    const { bus, engine, publish, begin } = setup();
    attachRecorder(engine, publish);
    const a = begin();
    bus.end(begin());
    bus.end(a);
    const b = begin();
    bus.start("agent", { parent: b });
    bus.end(b);
    const c = begin();
    for (let i = 0; i <= MAX_SPANS; i++) bus.end(bus.start("agent", { parent: c }));
    bus.end(c);
    expect(publish.mock.calls).toEqual([[null], [null], [null]]);
    bus.end(begin());
    expect(publish.mock.calls.at(-1)?.[0]?.status).toBe("ok");
  });

  it("drops unsafe payloads, preserves unknown outcomes and matches reversed receipts by request ID", async () => {
    const { bus, engine, publish, begin } = setup();
    const action = guesthouse + "/tidewhistle_guesthouse#search_rooms";
    const args = { guests: 1, checkIn: "2027-03-01", checkOut: "2027-03-03" };
    const plan = [{ entry: { ref: action }, args }];
    const unsafe = { ok: true, freeRooms: [{ roomId: "garden", sleeps: 2, price: secret }] };
    const responses = [
      { status: "succeeded", result: unsafe },
      { status: "unknown", error: secret },
      { status: "succeeded", result: { ok: true, freeRooms: [], sly_data: secret } },
    ];
    engine.actions.execute = async (_, __, id) => [{ action, requestId: id + ":0", ...responses.shift()! }];
    attachRecorder(engine, publish);
    const parent = begin();
    const calls = await Promise.all([...responses].map(async () => {
      const id = bus.start("tool", { origin, parent, tool: "website_search_rooms", toolKind: "website" });
      const receipts = await engine.actions.execute(plan, () => true, crypto.randomUUID());
      return { id, resultPreview: JSON.stringify(receipts![0]).slice(0, 240) };
    }));
    for (const { id, resultPreview } of calls.reverse()) bus.end(id, { resultPreview });
    bus.end(parent);
    const trace = publish.mock.calls[0]![0]!;
    expect(exportTrace(trace)).not.toContain(secret);
    expect(trace.spans).toMatchObject([
      { outcome: "unobserved" }, { outcome: "unknown" },
      { outcome: "returned", search: { args, result: { freeRooms: [] } } },
    ]);
  });
});
