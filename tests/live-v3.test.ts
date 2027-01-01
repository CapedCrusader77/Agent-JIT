import { describe, expect, it, vi } from "vitest";
import { Provider, directOllamaFetch, emptyUsage, preview, providerConfig } from "../benchmarks/live-provider";
import { cost, liveReportSchema, summarize, type LiveReport, type LiveRow } from "../benchmarks/live-report";
import { tasks, training } from "../benchmarks/live-dataset";
import { compileFamily, replay } from "../benchmarks/live-workflows";
import { abortable } from "../benchmarks/live-runner";
import { configureEvaluationDeadline } from "../benchmarks/live-deadline";

const env = { AGENTJIT_PROVIDER_URL:"https://provider.example/v1", AGENTJIT_MODEL:"test-model",
  AGENTJIT_PROVIDER_KEY:"placeholder", AGENTJIT_INPUT_USD_PER_MILLION:"1",
  AGENTJIT_OUTPUT_USD_PER_MILLION:"2", AGENTJIT_MAX_USD:"1", AGENTJIT_LIVE_LIMIT:"2" };
const row = (method: LiveRow["method"], id: string, tokens: number | null): LiveRow => ({
  taskId:id, family:"guesthouse", method, outcome:"completed", correct:true, error:"none",
  modelRequests:method === "standard" ? 1 : 0, toolCalls:1, inputTokens:tokens, outputTokens:tokens,
  totalTokens:tokens, latencyMs:20, modelMs:0, toolMs:1, estimatedUsd:tokens === null ? null : tokens/1e6, usageReports:0,
});
function report(): LiveReport {
  return { version:1, datasetVersion:"live-matched/v1", harnessVersion:"3.0", source:"test", state:"partial",
    startedAt:new Date().toISOString(), commit:null, providerOrigin:null, model:null, pricing:null,
    config:{maxTasks:2,maxRequests:2,maxUsd:null,maxOutputTokens:512}, environment:{node:"v22",platform:"test"},
    overhead:[], rows:[row("standard","a",100),row("agentjit","a",0),row("agentjit","b",null)] };
}
describe("V3 evaluation safeguards", () => {
  it("extends only the top evaluation composition clock within a fixed bound", () => {
    const makeCtx = vi.fn((args: any) => args);
    const engine = { _makeCtx: makeCtx };
    expect(() => configureEvaluationDeadline({ engine, timeoutMs: 1800001 })).toThrow();
    configureEvaluationDeadline({ engine, timeoutMs: 600000 });
    const resume = vi.fn(), composition = { deadline: 0, clock: { resume } };
    const start = Date.now();
    engine._makeCtx({ isTop: true, composition });
    expect(composition.deadline).toBeGreaterThanOrEqual(start + 600000);
    expect(resume).toHaveBeenCalledTimes(1);
    engine._makeCtx({ isTop: false, composition });
    expect(resume).toHaveBeenCalledTimes(1);
  });
  it("cancels a provider request when the browser turn ends", async () => {
    const turn = new AbortController();
    const fetcher = vi.fn(async (_url: string, init: RequestInit) => await new Promise<Response>((_, reject) => {
      init.signal!.addEventListener("abort", () => reject(init.signal!.reason), { once: true });
    }));
    const p = new Provider(providerConfig(env), "placeholder", new AbortController().signal, fetcher as typeof fetch);
    const usage = emptyUsage();
    const pending = p.request({}, usage, turn.signal);
    turn.abort();
    await expect(pending).rejects.toThrow(/^timeout$/);
    expect(usage.failure).toBe("timeout");
  });
  it("keeps every matched dataset category within the configured task limit", () => {
    expect(tasks).toHaveLength(20);
    expect(new Set(tasks.map(t => t.category)).size).toBe(10);
    expect(providerConfig(env).maxTasks).toBe(4);
    expect(providerConfig({...env, AGENTJIT_MAX_TASKS:"20"}).maxTasks).toBe(20);
  });
  it("previews without requests and rejects insecure endpoints", () => {
    const fetcher = vi.fn();
    expect(preview(providerConfig(env))).toMatchObject({mode:"dry_run",maxRequests:2});
    expect(fetcher).not.toHaveBeenCalled();
    expect(() => providerConfig({...env,AGENTJIT_PROVIDER_URL:"http://provider.example"})).toThrow();
    expect(() => providerConfig({...env,AGENTJIT_PROVIDER_URL:"https://user:pass@provider.example"})).toThrow();
  });
  it("requires credentials, rates and budget", () => {
    const c = providerConfig(env), signal = new AbortController().signal;
    expect(() => new Provider(c,"",signal)).toThrow();
    expect(() => new Provider({...c,maxUsd:null},"placeholder",signal)).toThrow();
    expect(() => new Provider({...c,pricing:null},"placeholder",signal)).toThrow();
  });
  it("limits Ollama to the local endpoint and sends no credentials", async () => {
    const local = providerConfig({ AGENTJIT_PROVIDER_MODE: "ollama", AGENTJIT_LIVE_LIMIT: "1" });
    expect(preview(local)).toMatchObject({ providerKind: "ollama", maxEstimatedUsd: 0, approvedBudgetUsd: 0 });
    expect(preview(local).requestTimeoutSeconds).toBe(600);
    expect(providerConfig({ AGENTJIT_PROVIDER_MODE: "ollama", AGENTJIT_OLLAMA_TIMEOUT_SECONDS: "1200" }).requestTimeoutSeconds).toBe(1200);
    expect(() => providerConfig({ AGENTJIT_PROVIDER_MODE: "ollama", AGENTJIT_OLLAMA_TIMEOUT_SECONDS: "1801" })).toThrow();
    expect(() => providerConfig({ AGENTJIT_PROVIDER_MODE: "ollama", AGENTJIT_PROVIDER_URL: "http://example.com/v1" })).toThrow();
    expect(() => providerConfig({ AGENTJIT_PROVIDER_MODE: "ollama", AGENTJIT_MODEL: "model:cloud" })).toThrow();
    expect(() => providerConfig({ AGENTJIT_PROVIDER_URL: "http://127.0.0.1:11434/v1" })).toThrow();
    const fetcher = vi.fn(async (url: string) => new Response(JSON.stringify(url.endsWith("/api/status") ?
      { cloud: { disabled: true } } : { choices: [{ message: { content: "ok" } }],
      usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 } })));
    const provider = new Provider(local, "", new AbortController().signal, fetcher as typeof fetch);
    const usage = emptyUsage();
    await provider.request({ messages: [] }, usage);
    expect(fetcher).toHaveBeenCalledWith("http://127.0.0.1:11434/v1/chat/completions", expect.objectContaining({
      redirect: "error", headers: { "Content-Type": "application/json" },
    }));
    await expect(provider.request({}, usage)).rejects.toThrow("budget");
    expect(usage.total).toBe(7);
  });
  it("refuses local inference unless the daemon reports cloud disabled", async () => {
    const local = providerConfig({ AGENTJIT_PROVIDER_MODE: "ollama" });
    for (const status of [{ cloud: { disabled: false } }, {}, { cloud: { disabled: "true" } }]) {
      const fetcher = vi.fn(async () => new Response(JSON.stringify(status)));
      const p = new Provider(local, "", new AbortController().signal, fetcher as typeof fetch);
      const usage = emptyUsage();
      await expect(p.request({}, usage)).rejects.toThrow(/^provider$/);
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(usage.requests).toBe(0);
    }
    await expect(directOllamaFetch("http://example.com/api/status")).rejects.toThrow();
    await expect(directOllamaFetch("http://127.0.0.1:11434/api/create")).rejects.toThrow();
  });
  it("enforces the output limit even if the input supplies a competing limit", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] })));
    const p = new Provider(providerConfig(env), "placeholder", new AbortController().signal, fetcher as typeof fetch);
    await p.request({ max_completion_tokens: 99999, max_tokens: 99999 }, emptyUsage());
    const body = JSON.parse(String((fetcher.mock.calls as unknown[][])[0]?.[1] &&
      ((fetcher.mock.calls as unknown[][])[0]![1] as RequestInit).body));
    expect(body.max_tokens).toBe(512);
    expect(body.max_completion_tokens).toBeUndefined();
  });
  it("enforces the request cap across concurrent Ollama status checks", async () => {
    const fetcher = vi.fn(async (url: string) => {
      await Promise.resolve();
      return new Response(JSON.stringify(url.endsWith("/api/status") ?
        { cloud: { disabled: true } } : { choices: [{ message: { content: "ok" } }] }));
    });
    const p = new Provider(providerConfig({ AGENTJIT_PROVIDER_MODE: "ollama", AGENTJIT_LIVE_LIMIT: "1" }),
      "", new AbortController().signal, fetcher as typeof fetch);
    const results = await Promise.allSettled([p.request({}, emptyUsage()), p.request({}, emptyUsage())]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter(r => r.status === "rejected")).toHaveLength(1);
    expect(fetcher.mock.calls.filter(([url]) => url.endsWith("/chat/completions"))).toHaveLength(1);
  });
  it("accepts only the designated loopback origin for Ollama reports", () => {
    const r = { ...report(), source: "live", providerKind: "ollama", providerOrigin: "http://127.0.0.1:11434",
      model: "qwen3:4b-instruct", pricing: { inputPerMillion: 0, outputPerMillion: 0 } };
    expect(liveReportSchema.safeParse(r).success).toBe(true);
    expect(liveReportSchema.safeParse({ ...r, providerOrigin: "http://example.com" }).success).toBe(false);
    expect(liveReportSchema.safeParse({ ...r, providerKind: "https" }).success).toBe(false);
  });
  it("enforces request and budget limits without retries", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({choices:[{message:{content:"ok"}}]})));
    const p = new Provider(providerConfig(env),"placeholder",new AbortController().signal,fetcher as typeof fetch);
    const u = emptyUsage();
    await p.request({messages:[]},u); await p.request({messages:[]},u);
    await expect(p.request({messages:[]},u)).rejects.toThrow("budget");
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(u.input).toBeNull();
    const low = new Provider({...providerConfig(env),maxUsd:1e-9},"placeholder",new AbortController().signal,fetcher as typeof fetch);
    await expect(low.request({},emptyUsage())).rejects.toThrow("budget");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("stops on cancellation and does not expose provider errors", async () => {
    const controller = new AbortController(); controller.abort();
    const fetcher = vi.fn();
    const p = new Provider(providerConfig(env),"placeholder",controller.signal,fetcher as typeof fetch);
    await expect(p.request({},emptyUsage())).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
    const failing = new Provider(providerConfig(env),"placeholder",new AbortController().signal,
      vi.fn(async () => { throw new Error("secret detail"); }) as typeof fetch);
    await expect(failing.request({},emptyUsage())).rejects.toThrow(/^provider$/);
  });
  it("halts after reported usage exceeds the reserved budget", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({
      choices:[{message:{content:"ok"}}],usage:{prompt_tokens:2000000,completion_tokens:10,total_tokens:2000010}
    })));
    const p = new Provider(providerConfig(env),"placeholder",new AbortController().signal,fetcher as typeof fetch);
    const usage = emptyUsage();
    await expect(p.request({},usage)).rejects.toThrow("budget");
    await expect(p.request({},usage)).rejects.toThrow("budget");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(usage.input).toBe(2000000);
  });
  it("cancels startup without waiting for readiness", async () => {
    const controller = new AbortController();
    const waiting = abortable(new Promise<void>(() => {}),controller.signal);
    controller.abort();
    await expect(waiting).rejects.toMatchObject({name:"AbortError"});
  });
  it("calculates costs and matched summaries without inventing missing usage", () => {
    expect(cost(100,50,{inputPerMillion:1,outputPerMillion:2})).toBe(0.0002);
    expect(cost(null,50,{inputPerMillion:1,outputPerMillion:2})).toBeNull();
    const r = liveReportSchema.parse(report());
    const jit = summarize(r).find(s => s.method === "agentjit")!;
    expect(jit).toMatchObject({matchedPairs:1,tokenPairs:1,tokenSamples:1,tokenSavings:1});
    expect(jit.p95LatencyMs).toBeNull();
    expect(liveReportSchema.safeParse({...r,rows:[...r.rows,r.rows[0]]}).success).toBe(false);
    expect(liveReportSchema.safeParse({...r,extra:"secret"}).success).toBe(false);
  });
  it("keeps training inputs separate and compiles both families", async () => {
    for (const family of ["guesthouse","tours","pizza"] as const) {
      const seeds = training(family);
      expect(seeds.some(e => tasks.some(t => JSON.stringify(t.input) === JSON.stringify(e.input)))).toBe(false);
      const compiled = await compileFamily(family);
      expect(compiled.program.version).toBe(2);
      expect(replay(compiled).steps.every(s => s.op === "call")).toBe(true);
    }
  });
});
