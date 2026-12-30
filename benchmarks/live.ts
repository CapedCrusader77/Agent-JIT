import { readFile, writeFile } from "node:fs/promises";
import { fixture } from "./evaluate";

// One provider request per independent room-choice task. This measures a
// bounded next-tool decision, not end-to-end agent performance.
export async function live(args: string[]) {
  const execute = args.includes("--execute");
  const limit = Number(process.env.AGENTJIT_LIVE_LIMIT ?? 5);
  if (!Number.isInteger(limit) || limit < 1 || limit > 120) throw new Error("Limit must be 1 to 120");
  const manifest = JSON.parse(await readFile(".upstream/agentic-web/examples/guesthouse_agentified/agent-manifest.json", "utf8"));
  const network = JSON.parse(await readFile(".upstream/agentic-web/examples/guesthouse_agentified/tidewhistle_guesthouse.network.json", "utf8"));
  const base = new URL(process.env.AGENTJIT_PROVIDER_URL ?? manifest.llm_router.base_url);
  if (base.protocol !== "https:" || base.username || base.password || base.search || base.hash)
    throw new Error("Provider must be an HTTPS URL without credentials or query");
  const model = process.env.AGENTJIT_MODEL ?? network.llm_config.model_name;
  const dataset = JSON.parse(await readFile("benchmarks/datasets/scenarios.json", "utf8"));
  const cases: { id: string; category: string }[] = dataset.scenarios.filter((s: { category: string }) => s.category === "fresh_data").slice(0, limit);
  const requests = cases.map(s => {
    const f = fixture(Number(s.id.slice(4)) - 1);
    const body = {
      model, stream: false, max_tokens: 128,
      messages: [
        { role: "system", content: "Choose the unique cheapest available room. Call quote_stay once with its roomId." },
        { role: "user", content: JSON.stringify(f.search.result) },
      ],
      tools: [{ type: "function", function: { name: "quote_stay", description: "Request a quote for the selected room.",
        parameters: { type: "object", properties: { roomId: { type: "string" } }, required: ["roomId"], additionalProperties: false } } }],
      tool_choice: "auto",
    };
    return { id: s.id, body, expected: f.quote.args.roomId };
  });
  const inputRate = Number(process.env.AGENTJIT_INPUT_USD_PER_MILLION);
  const outputRate = Number(process.env.AGENTJIT_OUTPUT_USD_PER_MILLION);
  const priced = Number.isFinite(inputRate) && inputRate > 0 && Number.isFinite(outputRate) && outputRate > 0;
  // UTF-8 bytes plus framing is an estimate, not a provider billing guarantee.
  const estimatedInputTokens = requests.reduce((n, r) => n + Buffer.byteLength(JSON.stringify(r.body)) + 256, 0);
  const estimatedUsd = priced ? (estimatedInputTokens * inputRate + requests.length * 128 * outputRate) / 1e6 : null;
  const plan = { mode: execute ? "execute" : "dry_run", requests: requests.length, model, providerOrigin: base.origin,
    estimatedUsd, estimateBasis: "UTF-8 bytes plus 256 framing tokens per request and 128 output tokens" };
  if (!execute) return plan;
  const budget = Number(process.env.AGENTJIT_MAX_USD);
  const key = process.env.AGENTJIT_PROVIDER_KEY;
  if (!key || !priced || !Number.isFinite(budget) || budget <= 0 || estimatedUsd! > budget)
    throw new Error("Execution requires a key, positive rates and a sufficient explicit USD budget");
  console.error(JSON.stringify({ ...plan, maxUsd: budget }));
  const rows = [];
  for (const r of requests) {
    try {
      const response = await fetch(base.href.replace(/\/$/, "") + "/chat/completions", {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(60000),
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
        body: JSON.stringify(r.body),
      });
      if (!response.ok) { rows.push({ id: r.id, status: "HTTP_ERROR", httpStatus: response.status }); break; }
      const data = await response.json();
      const calls = data.choices?.[0]?.message?.tool_calls;
      let roomId: unknown;
      try {
        if (calls?.length === 1 && calls[0]?.function?.name === "quote_stay")
          roomId = JSON.parse(calls[0].function.arguments).roomId;
      } catch { /* invalid tool arguments count as incorrect */ }
      const usage = Object.fromEntries(["prompt_tokens", "completion_tokens", "total_tokens"]
        .filter(k => Number.isSafeInteger(data.usage?.[k]) && data.usage[k] >= 0).map(k => [k, data.usage[k]]));
      rows.push({ id: r.id, status: "OBSERVED", correct: roomId === r.expected, usage });
    } catch { rows.push({ id: r.id, status: "REQUEST_FAILED" }); break; }
  }
  const result = { ...plan, rows, scope: "single next-tool choice on synthetic searches" };
  await writeFile("benchmarks/results/live-latest.json", JSON.stringify(result, null, 2) + "\n");
  return result;
}
