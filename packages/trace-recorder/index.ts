import {
  guesthouse, tours, departuresRef, departureReceipt, departuresArgs, MAX_DECISIONS, MAX_SPANS, quote, quoteArgs, quoteRef, search, searchArgs, searchRef,
  toolName, traceSchema, usage, usdCents, type Quote, type Search, type Span, type Trace,
} from "./schema";
import { projectDepartures } from "../schema-compiler/catalog";
export { exportTrace, importTrace, traceSchema, guesthouse, tours, pizza, type Trace } from "./schema";

// Structural subset of the starter, after boot() and the site's UI hooks.
type Receipt = {
  action: string; requestId: string; status: string;
  result?: unknown;
};
type Info = { kind: string; phase?: string; peerOrigin: string };
type Item = { origin: string };
export interface Engine {
  top: { base: string; network: { name: string } };
  trace: EventTarget;
  actions: { execute(plan: unknown, confirm: unknown, id: string): Promise<Receipt[] | null> };
  onConsent(info: Info): Promise<string>;
  onActionConfirm(items: Item[]): Promise<boolean>;
}
type BusEvent = {
  kind: string; phase: string; id: string; parent: string; t: number; wall: number;
  origin: string; peerOrigin?: string; durationMs: number; status: string;
  tool?: string; toolKind?: string; resultPreview?: string;
  mock?: boolean; httpStatus?: number; usage?: Record<string, unknown>;
};
type Decision = Trace["consent"][number];
type Tool = Extract<Span, { kind: "tool" }>;
type Observation = Pick<Tool, "outcome" | "search" | "quote" | "departures">;
const hosts = new Map(([guesthouse, tours] as const).map(origin => [new URL(origin).host, origin] as const));
function site(host?: string): Span["origin"] {
  return hosts.get(host ?? "") ?? "unrecognized";
}

// Apply the same narrow contract to training receipts and fresh runtime reads.
export function projectRead(action: string, args: unknown, result: unknown): Search | Quote | undefined {
  if (!result || typeof result !== "object" || Array.isArray(result)) return;
  const raw = result as Record<string, unknown>;
  if (typeof raw.ok !== "boolean") return;
  if (action === searchRef) {
    const input = searchArgs.safeParse(args).data;
    if (!input || Object.entries(input).some(([key, value]) => Object.hasOwn(raw, key) && raw[key] !== value)) return;
    const rooms = raw.ok ? raw.freeRooms : [];
    if (!Array.isArray(rooms) || rooms.length > 4) return;
    return search.safeParse({
      action, toolSchemaVersion: "tidewhistle.search_rooms/v1", args: input,
      result: raw.ok ? {
        ok: true, freeRooms: rooms.map(r => ({ roomId: r?.roomId, sleeps: r?.sleeps, price: r?.price })),
      } : { ok: false },
    }).data;
  }
  if (action === quoteRef) {
    const input = quoteArgs.safeParse(args).data;
    if (!input) return;
    if (raw.ok && (Object.entries(input).some(([key, value]) => raw[key] !== value) ||
        !Array.isArray(raw.extras) || raw.extras.length !== 0)) return;
    return quote.safeParse({
      action, toolSchemaVersion: "tidewhistle.quote_stay/v1", args: input,
      result: raw.ok ? { ok: true, totalCents: usdCents.safeParse(raw.total).data } : { ok: false },
    }).data;
  }
}

// The native trace only includes a preview. Match the runtime-generated
// receipt header, never the model call ID, dispatch order or result text.
function observeReceipt(r: Receipt, args: unknown): Observation {
  if (r.status !== "succeeded") return { outcome: "unknown" };
  if (r.action === departuresRef) {
    try {
      const input = departuresArgs.parse(args);
      const departures = departureReceipt.parse({ args: input, result: projectDepartures(r.result, input.date) });
      return { outcome: "returned", departures };
    } catch { return { outcome: "unobserved" }; }
  }
  if (r.action !== searchRef && r.action !== quoteRef) {
    const refused = r.result && typeof r.result === "object" && "ok" in r.result && r.result.ok === false;
    return { outcome: refused ? "refused" : "returned" };
  }
  const read = projectRead(r.action, args, r.result);
  if (!read) return { outcome: "unobserved" };
  const outcome = read.result.ok ? "returned" : "refused";
  return read.action === searchRef
    ? { outcome, search: read as Search }
    : { outcome, quote: read as Quote };
}

class Turn {
  readonly spans = new Map<string, Span>();
  readonly pending = new Set<string>();
  readonly receipts = new Map<string, Observation>();
  readonly consent: Decision[] = [];
  readonly executionId = crypto.randomUUID();
  constructor(readonly id: string, readonly wall: number, readonly start: number, readonly origin: typeof guesthouse | typeof tours) {}

  receipt(r: Receipt, plan: unknown) {
    if (this.receipts.size >= MAX_SPANS || !Array.isArray(plan) || plan.length !== 1) return;
    if (r.action !== plan[0]?.entry?.ref || !/^[-a-f0-9]{36}:0$/.test(r.requestId)) return;
    const prefix = JSON.stringify({ action: r.action, requestId: r.requestId, status: r.status }).slice(0, -1) + ",";
    if (prefix.length <= 240) this.receipts.set(prefix, observeReceipt(r, plan[0].args));
  }

  open(e: BusEvent) {
    if (e.parent !== this.id && !this.spans.has(e.parent)) return;
    const base = {
      id: e.id, parent: e.parent, startMs: e.t - this.start, durationMs: 0,
      origin: site(e.peerOrigin ?? e.origin), status: "ok" as const,
    };
    switch (e.kind) {
      case "model_call":
        this.spans.set(e.id, { ...base, kind: e.kind, mock: e.mock ?? null });
        break;
      case "tool":
        this.spans.set(e.id, {
          ...base, kind: e.kind, name: toolName.safeParse(e.tool).data ?? "unrecognized",
          outcome: e.toolKind === "unknown" ? "error" : "unobserved",
        });
        break;
      case "agent": case "remote_fetch": case "remote_call":
        this.spans.set(e.id, { ...base, kind: e.kind });
        break;
      default: return;
    }
    if (this.spans.size > MAX_SPANS) throw new Error("Span limit");
    this.pending.add(e.id);
  }

  close(e: BusEvent) {
    const s = this.spans.get(e.id);
    if (!s || !this.pending.delete(e.id)) return;
    s.durationMs = e.durationMs;
    s.status = e.status === "ok" || e.status === "steered" ? e.status : "error";
    if (s.kind === "model_call") {
      s.mock = e.mock ?? s.mock;
      if (e.httpStatus !== undefined) s.httpStatus = e.httpStatus;
      if (e.usage) {
        const { prompt_tokens, completion_tokens, total_tokens } = e.usage;
        const parsed = usage.safeParse({ prompt_tokens, completion_tokens, total_tokens });
        if (parsed.success) s.usage = parsed.data;
      }
    }
    if (s.kind !== "tool") return;
    if (s.status === "error") s.outcome = "error";
    else if (e.toolKind === "website") {
      for (const [prefix, observation] of this.receipts) {
        if (e.resultPreview?.startsWith(prefix)) {
          Object.assign(s, observation);
          this.receipts.delete(prefix);
          return;
        }
      }
      if (e.resultPreview?.endsWith('"status":"cancelled","message":"Customer declined; nothing was submitted."}')) {
        s.outcome = "cancelled";
      }
    }
  }

  finish(e: BusEvent): Trace {
    if (this.pending.size) throw new Error("Unfinished spans");
    const spans = [...this.spans.values()];
    return traceSchema.parse({
      version: 1, executionId: this.executionId, runId: this.id, origin: this.origin,
      startedAt: this.wall, durationMs: e.durationMs, status: e.status,
      modelCallCount: spans.filter(s => s.kind === "model_call").length,
      spans, consent: this.consent,
    });
  }
}

// One UI turn at a time. A recording failure discards the turn. It must
// never turn a successful action into an error or cause a second dispatch.
export function attachRecorder(engine: Engine, publish: (trace: Trace | null) => void) {
  const origin = engine.top.base;
  if (!((origin === guesthouse && engine.top.network.name === "tidewhistle_guesthouse") ||
        (origin === tours && engine.top.network.name === "marrow_point_harbor_tours")) ||
      typeof engine.onConsent !== "function" || typeof engine.onActionConfirm !== "function") {
    throw new Error("Expected a reviewed mounted example with consent UI");
  }
  let turn: Turn | undefined;
  const active = new Set<string>();
  const notify = (value: Trace | null) => {
    try { publish(value); } catch { /* isolate the observer */ }
  };
  function discard() { turn = undefined; notify(null); }
  function listen(event: Event) {
    const e = (event as CustomEvent<BusEvent>).detail;
    try {
      if (e.kind === "run") {
        if (e.phase === "start") {
          active.add(e.id);
          if (active.size > 1) return discard();
          turn = new Turn(e.id, e.wall, e.t, origin);
        } else if (e.phase === "end") {
          active.delete(e.id);
          if (turn?.id !== e.id) return;
          const result = turn.finish(e);
          turn = undefined;
          notify(result);
        }
      } else if (e.phase === "start") turn?.open(e);
      else if (e.phase === "end") turn?.close(e);
    } catch { discard(); }
  }
  function record(t: Turn | undefined, decision: Omit<Decision, "atMs">) {
    if (!t || turn !== t) return;
    if (t.consent.length >= MAX_DECISIONS) return discard();
    t.consent.push({ ...decision, atMs: performance.now() - t.start });
  }
  const { onConsent, onActionConfirm, actions } = engine;
  const { execute } = actions;
  const contact: Engine["onConsent"] = async info => {
    const t = turn;
    const answer = await onConsent.call(engine, info);
    record(t, {
      kind: info.kind === "network" ? "network" : info.phase === "discover" ? "mcp-discover" : "mcp-call",
      origin: site(info.peerOrigin),
      decision: answer === "allow" || answer === "always" || answer === "decline" ? answer : "invalid",
    });
    return answer;
  };
  const confirm: Engine["onActionConfirm"] = async items => {
    const t = turn;
    const answer = await onActionConfirm.call(engine, items);
    for (const { origin } of items) record(t, {
      kind: "action", origin: origin === guesthouse || origin === tours ? origin : "unrecognized",
      decision: answer ? "allow" : "decline",
    });
    return answer;
  };
  const observe: Engine["actions"]["execute"] = async (plan, review, id) => {
    const t = turn;
    const receipts = await execute.call(actions, plan, review, id);
    try {
      if (t && turn === t && receipts?.length === 1) t.receipt(receipts[0]!, plan);
    } catch { discard(); }
    return receipts;
  };
  engine.trace.addEventListener("event", listen);
  engine.onConsent = contact;
  engine.onActionConfirm = confirm;
  actions.execute = observe;
  return () => {
    turn = undefined;
    engine.trace.removeEventListener("event", listen);
    if (engine.onConsent === contact) engine.onConsent = onConsent;
    if (engine.onActionConfirm === confirm) engine.onActionConfirm = onActionConfirm;
    if (actions.execute === observe) actions.execute = execute;
  };
}
