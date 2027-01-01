import { cost, type LiveRow } from "./live-report";
import { readFileSync } from "node:fs";
import { request } from "node:http";
import { connect } from "node:net";

export const outputLimit = 512;
export const inputByteLimit = 65536;
export const ollamaBase = "http://127.0.0.1:11434/v1";

// A direct socket avoids environment proxy settings, including Node's
// --use-env-proxy. Only the two fixed Ollama routes are accepted.
export const directOllamaFetch: typeof fetch = async (input, init) => {
  const url = new URL(String(input));
  const method = init?.method ?? "GET";
  if (url.origin !== "http://127.0.0.1:11434" || url.search || url.hash || url.username || url.password ||
      !((method === "GET" && url.pathname === "/api/status") ||
        (method === "POST" && url.pathname === "/v1/chat/completions")) ||
      (init?.body != null && typeof init.body !== "string")) throw new Error("Invalid local request");
  return await new Promise<Response>((resolve, reject) => {
    const req = request({ hostname: "127.0.0.1", port: 11434, path: url.pathname, method,
      headers: Object.fromEntries(new Headers(init?.headers)), signal: init?.signal ?? undefined,
      createConnection: () => connect({ host: "127.0.0.1", port: 11434 }) }, res => {
      const chunks: Buffer[] = [];
      let size = 0;
      res.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > 4 * 1024 * 1024) { res.destroy(new Error("Local response too large")); return; }
        chunks.push(chunk);
      });
      res.on("error", reject);
      res.on("end", () => {
        if (res.statusCode !== 200) { reject(new Error("Local request failed")); return; }
        resolve(new Response(Uint8Array.from(Buffer.concat(chunks)), { status: res.statusCode }));
      });
    });
    req.on("error", reject);
    req.end(typeof init?.body === "string" ? init.body : undefined);
  });
};
export function providerConfig(env: NodeJS.ProcessEnv) {
  const root = ".upstream/agentic-web/examples/guesthouse_agentified/";
  const manifest = JSON.parse(readFileSync(root+"agent-manifest.json","utf8"));
  const network = JSON.parse(readFileSync(root+"tidewhistle_guesthouse.network.json","utf8"));
  const kind = env.AGENTJIT_PROVIDER_MODE ?? "https";
  if (kind !== "https" && kind !== "ollama") throw new Error("Invalid provider mode");
  const url = new URL(env.AGENTJIT_PROVIDER_URL ?? (kind === "ollama" ? ollamaBase : manifest.llm_router.base_url));
  if (kind === "ollama" && url.href.replace(/\/$/, "") !== ollamaBase)
    throw new Error("Ollama must use the local loopback endpoint");
  if (kind === "https" && (url.protocol !== "https:" || url.username || url.password || url.search || url.hash))
    throw new Error("Provider URL must use HTTPS without credentials, query or fragment");
  const model = env.AGENTJIT_MODEL ?? (kind === "ollama" ? "qwen3:4b-instruct" : network.llm_config.model_name);
  if (!/^[A-Za-z0-9_.:/-]{1,120}$/.test(model)) throw new Error("Invalid model identifier");
  if (kind === "ollama" && /cloud/i.test(model)) throw new Error("Ollama mode requires a local model");
  function integer(name: string, fallback: number, max: number) {
    const n = Number(env[name] ?? fallback);
    if (!Number.isSafeInteger(n) || n < 1 || n > max) throw new Error("Invalid " + name);
    return n;
  }
  const maxTasks = integer("AGENTJIT_MAX_TASKS", 4, 20);
  const maxRequests = integer("AGENTJIT_LIVE_LIMIT", 10, 200);
  const requestTimeoutSeconds = kind === "ollama" ? integer("AGENTJIT_OLLAMA_TIMEOUT_SECONDS", 600, 1800) : 60;
  const input = Number(env.AGENTJIT_INPUT_USD_PER_MILLION);
  const output = Number(env.AGENTJIT_OUTPUT_USD_PER_MILLION);
  const pricing = kind === "ollama" ? { inputPerMillion: 0, outputPerMillion: 0 } : Number.isFinite(input) && input > 0 && Number.isFinite(output) && output > 0
    ? { inputPerMillion: input, outputPerMillion: output } : null;
  const budget = Number(env.AGENTJIT_MAX_USD);
  const maxUsd = kind === "ollama" ? 0 : Number.isFinite(budget) && budget > 0 ? budget : null;
  return { kind: kind as "https" | "ollama", url: url.href.replace(/\/$/, ""), origin: url.origin, model, maxTasks, maxRequests, requestTimeoutSeconds, pricing, maxUsd };
}
export function preview(c: ReturnType<typeof providerConfig>) {
  return { mode: "dry_run", providerKind: c.kind, maxTasks: c.maxTasks, maxRequests: c.maxRequests, providerOrigin: c.origin, model: c.model,
    maxEstimatedUsd: cost((inputByteLimit + 256) * c.maxRequests, outputLimit * c.maxRequests, c.pricing),
    approvedBudgetUsd: c.maxUsd, requestTimeoutSeconds: c.requestTimeoutSeconds, basis: "Conservative byte-based input estimate and 512 output tokens per request" };
}
export type Usage = { requests: number; ms: number; input: number | null; output: number | null; total: number | null; reports: number; failure?: "budget" | "provider" | "timeout" };
export class Provider {
  private reserved = 0;
  requests = 0;
  constructor(readonly config: ReturnType<typeof providerConfig>, private key: string,
    private signal: AbortSignal, private fetcher?: typeof fetch) {
    if (config.kind === "ollama" ? config.url !== ollamaBase || config.maxUsd !== 0 ||
        config.pricing?.inputPerMillion !== 0 || config.pricing?.outputPerMillion !== 0 :
        !key || !config.pricing || !config.maxUsd) throw new Error("Provider configuration is incomplete");
  }
  async request(raw: Record<string, unknown>, usage: Usage, requestSignal?: AbortSignal) {
    const signal = requestSignal ? AbortSignal.any([this.signal, requestSignal]) : this.signal;
    signal.throwIfAborted();
    const { max_completion_tokens: _ignored, ...parameters } = raw;
    const body = JSON.stringify({ ...parameters, model: this.config.model, stream: false, max_tokens: outputLimit });
    const bytes = Buffer.byteLength(body);
    const estimate = cost(bytes + 256, outputLimit, this.config.pricing)!;
    if (bytes > inputByteLimit || this.requests >= this.config.maxRequests ||
        this.reserved + estimate > this.config.maxUsd!) { usage.failure = "budget"; throw new Error("budget"); }
    const fetcher = this.fetcher ?? (this.config.kind === "ollama" ? directOllamaFetch : fetch);
    if (this.config.kind === "ollama") {
      try {
        const status = await fetcher(this.config.origin + "/api/status", {
          redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
        });
        if (!status.ok || (await status.json() as { cloud?: { disabled?: boolean } }).cloud?.disabled !== true)
          throw new Error("Cloud must be disabled");
      } catch {
        usage.failure = signal.aborted ? "timeout" : "provider";
        throw new Error(usage.failure);
      }
    }
    signal.throwIfAborted();
    // Status verification yields to other requests. Recheck the shared limit
    // immediately before reserving and starting inference.
    if (this.requests >= this.config.maxRequests || this.reserved + estimate > this.config.maxUsd!) {
      usage.failure = "budget"; throw new Error("budget");
    }
    this.reserved += estimate;
    this.requests++; usage.requests++;
    const start = performance.now();
    const timeout = AbortSignal.timeout(this.config.requestTimeoutSeconds * 1000);
    try {
      const response = await fetcher(this.config.url + "/chat/completions", {
        method: "POST", redirect: "error", signal: AbortSignal.any([signal, timeout]),
        headers: { "Content-Type": "application/json", ...(this.config.kind === "https" ? { Authorization: "Bearer " + this.key } : {}) }, body,
      });
      if (!response.ok) throw new Error("provider");
      const data = await response.json() as any;
      const message = data.choices?.[0]?.message;
      if (!message || typeof message !== "object") throw new Error("provider");
      const safe = (n: unknown): number | null => Number.isSafeInteger(n) && Number(n) >= 0 ? Number(n) : null;
      const input = safe(data.usage?.prompt_tokens), output = safe(data.usage?.completion_tokens), total = safe(data.usage?.total_tokens);
      const reportedCost = cost(input, output, this.config.pricing);
      if (reportedCost !== null) this.reserved += Math.max(0, reportedCost - estimate);
      const add = (a: number | null, b: number | null) => usage.requests === 1 ? b : a === null || b === null ? null : a + b;
      usage.input = add(usage.input, input); usage.output = add(usage.output, output); usage.total = add(usage.total, total);
      if (data.usage) usage.reports++;
      if (this.reserved > this.config.maxUsd!) {
        usage.failure = "budget";
        throw new Error("budget");
      }
      // The browser receives only the actual provider message needed by the runtime.
      return { model: this.config.model, choices: [{ delta: { content: message.content,
        tool_calls: Array.isArray(message.tool_calls) ? message.tool_calls.map((t: any, index: number) => ({ ...t, index })) : undefined },
        finish_reason: data.choices[0].finish_reason }], usage: data.usage };
    } catch {
      if (usage.failure === "budget") throw new Error("budget");
      usage.failure = signal.aborted || timeout.aborted ? "timeout" : "provider";
      throw new Error(usage.failure);
    }
    finally { usage.ms += performance.now() - start; }
  }
}
export function emptyUsage(): Usage { return { requests: 0, ms: 0, input: null, output: null, total: null, reports: 0 }; }
