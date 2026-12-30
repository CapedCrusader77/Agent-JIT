import { guesthouse, type Search } from "../trace-recorder/schema";
import type { Help } from "../runtime/session";
import { entryUrl } from "./index";

type Runtime = typeof import("../../.upstream/agentic-web/examples/guesthouse_agentified/runtime/index.js");
type Model = typeof import("../../.upstream/agentic-web/examples/guesthouse_agentified/runtime/model.js");
const modelUrl = guesthouse + "/runtime/model.js";

// Reuse the mounted site's front agent and selected client in an isolated
// one-turn engine. It gets no tools, previous messages or private context.
export async function offerHelp(engine: unknown, args: Search["args"], reason: string,
  signal: AbortSignal): Promise<Help> {
  if (location.origin !== guesthouse) return { status: "unavailable" };
  const { Engine, AgentNetwork, validateNetwork }: Runtime = await import(entryUrl);
  const { effectiveModel, isPlaceholderModel }: Model = await import(modelUrl);
  if (!(engine instanceof Engine) || engine.top?.base !== guesthouse ||
      engine.top.network?.name !== "tidewhistle_guesthouse" ||
      engine.top.network.findFrontMan() !== "tidewhistle_assistant") return { status: "unavailable" };
  const { top } = engine;
  const client = top.llm;
  const spec = engine.topFrontSpec();
  const selected = () => effectiveModel(engine.modelOverride, spec.llm_config?.model_name,
    top.network?.config.llm_config?.model_name);
  const model = selected();
  if (!client || client.trace !== engine.trace || (!client.mock && (isPlaceholderModel(model) ||
      (!client.publisherFunded && (!client.apiKey || client.apiKey === "demo"))))) return { status: "unavailable" };
  const base = client.baseUrl;
  const router = new URL(base);
  if ((router.protocol !== "https:" && router.origin !== guesthouse) ||
      router.username || router.password || router.search || router.hash) return { status: "unavailable" };
  const message = reason + "\nStay: " + JSON.stringify(args) +
    "\nSuggest how the visitor can adjust the search. No tools are available. Do not claim availability or a booking.";
  signal.throwIfAborted();
  const approved = await engine.askVisitor(() => {
    signal.throwIfAborted();
    return window.confirm(reason + "\nSend these stay details to " + router.origin +
      " for one model response? Charges may apply. No website actions will run.\n" + JSON.stringify(args));
  });
  signal.throwIfAborted();
  if (approved !== true) return { status: "declined" };
  const network = new AgentNetwork({
    tools: [{ name: spec.name, function: spec.function, instructions: spec.instructions, tools: [], max_steps: 1 }],
  }, engine.top.network.name);
  if (validateNetwork(network).errors.length) return { status: "unavailable" };
  const isolated = new Engine({ originUrl: guesthouse });
  isolated.modelOverride = model;
  let called = false;
  const llm: typeof client = Object.create(client);
  llm.chat = async request => {
      signal.throwIfAborted();
      if (called || request.tools?.length || engine.top !== top || top.llm !== client || client.baseUrl !== base ||
          selected() !== model || request.model !== model || top.base !== guesthouse)
        throw new Error("Fallback context changed");
      called = true;
      const result = await client.chat({
        ...request, signal: AbortSignal.any([signal, request.signal]), parentSpan: null,
      });
      if (result.toolCalls.length) throw new Error("Unexpected fallback tool proposal");
      return result;
  };
  isolated.top = { ...top, network, base: guesthouse, manifest: {}, llm };
  const result = await isolated.runTurn(message);
  signal.throwIfAborted();
  if (!called || !result.text.trim()) throw new Error("Missing model advice");
  return { status: "advice", text: result.text.slice(0, 2000) };
}
