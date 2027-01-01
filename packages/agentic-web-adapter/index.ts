import { z } from "zod";
import { projectRead } from "../trace-recorder";
import { GuardError } from "../runtime";
import { pinnedActionRegistry } from "./pinned-registry";
import {
  guesthouse, quoteArgs, quoteRef, searchArgs, searchRef, type Quote, type Search,
} from "../trace-recorder/schema";

type ReadName = "website_search_rooms" | "website_quote_stay";
type Args = Search["args"] | Quote["args"];
type Reader = (name: ReadName, args: Args) => Promise<Search | Quote>;

// Pin the starter's registered JSON Schema, including optional fields. We
// intentionally accept a narrower argument set (no extras) from workflows.
const string = z.literal("string");
const date = (description: string) => z.strictObject({ type: string, format: z.literal("date"), description: z.literal(description) });
const stay = {
  checkIn: date("Check-in date the visitor wants, YYYY-MM-DD."),
  checkOut: date("Check-out date the visitor wants, YYYY-MM-DD."),
  guests: z.strictObject({ type: z.literal("integer"), minimum: z.literal(0), maximum: z.literal(20), description: z.literal("Number of guests the visitor gave, counted as the house policies say.") }),
};
const fields = [z.literal("checkIn"), z.literal("checkOut"), z.literal("guests")] as const;
const object = { type: z.literal("object"), additionalProperties: z.literal(false) };
const searchSchema = z.strictObject({ ...object, required: z.tuple(fields), properties: z.strictObject(stay) });
export const quoteSchema = z.strictObject({
  ...object, required: z.tuple([z.literal("roomId"), ...fields]),
  properties: z.strictObject({
    ...stay,
    roomId: z.strictObject({
      type: string, description: z.literal("Room id from website_get_guesthouse_state."),
      enum: z.tuple([z.literal("harbor-view"), z.literal("lantern"), z.literal("garden"), z.literal("net-loft")]),
    }),
    extras: z.strictObject({
      type: z.literal("array"), description: z.literal("Extra ids from website_get_guesthouse_state, each once. Leave out for none."), maxItems: z.literal(10),
      items: z.strictObject({ type: string, enum: z.tuple([z.literal("breakfast"), z.literal("parking"), z.literal("late-checkout")]) }),
    }),
  }),
});

// Types come from the checkout. Import the actual modules served by the
// guesthouse at runtime, never a location from a trace or imported workflow.
type Runtime = typeof import("../../.upstream/agentic-web/examples/guesthouse_agentified/runtime/index.js");
type Runner = typeof import("../../.upstream/agentic-web/examples/guesthouse_agentified/runtime/runner.js");
export const entryUrl = guesthouse + "/runtime/index.js";
const runnerUrl = guesthouse + "/runtime/runner.js";
const networkName = "tidewhistle_guesthouse";
const front = "tidewhistle_assistant";

export function guesthouseReader(engine: unknown, signal?: AbortSignal): Reader {
  return async (name, input) => {
    signal?.throwIfAborted();
    if (name !== "website_search_rooms" && name !== "website_quote_stay") throw new Error("Unsupported read");
    if (globalThis.location?.origin !== guesthouse) throw new Error("Unexpected guesthouse origin");
    const isSearch = name === "website_search_rooms";
    const args = (isSearch ? searchArgs : quoteArgs).parse(input);
    const ref = isSearch ? searchRef : quoteRef;
    const actionName = name.slice("website_".length);
    const [{ Engine, ActionRegistry }, runner]: [Runtime, Runner] =
      await Promise.all([import(entryUrl), import(runnerUrl)]);
    if (!(engine instanceof Engine) || !engine.top?.network || !(engine.actions instanceof ActionRegistry) ||
        typeof engine.onConsent !== "function" || typeof engine.onActionConfirm !== "function") {
      throw new Error("Expected the mounted guesthouse runtime");
    }
    const { top, actions, trace } = engine;
    const { base, manifest, network } = top;
    const publication = manifest.networks?.[0];
    if (base !== guesthouse || network.name !== networkName || network.findFrontMan() !== front ||
        publication?.name !== networkName || publication.front_man !== front ||
        publication.hocon !== "./tidewhistle_guesthouse.network.json" ||
        manifest.actions?.version !== 1 || manifest.actions.module !== "./site-actions.js" ||
        !Array.isArray(manifest.actions.agentTools) || !manifest.actions.agentTools.includes(actionName)) {
      throw new Error("Guesthouse network or manifest changed");
    }
    const tools = network.getAgentSpec(front)?.tools;
    const tool = network.classifyTool(name);
    if (!Array.isArray(tools) || !tools.includes(name) || tool.kind !== "toolbox" ||
        tool.spec?.toolbox !== name || tool.spec.args?.url) throw new Error("Read unavailable to front agent");

    // Resolve only this declared capability. Building the entire front-agent
    // table could trigger unrelated MCP discovery. No model, key or history.
    const ctx = { baseOrigin: base, network, manifest, actions, trace, isTop: true, slyData: {} };
    const { toolByName } = await runner.buildToolTable(ctx, { tools: [name] }, [], null);
    const entry = toolByName.get(name);
    const action = actions.entries.get(ref);
    if (entry?.kind !== "website" || entry.ref !== ref || action?.ref !== ref || action.name !== actionName ||
        action.base !== guesthouse || action.network !== networkName ||
        action.effect !== "read" || action.availability !== "local-only" || action.outputSchema !== undefined ||
        action.slyData.reads.length || action.slyData.writes.length) {
      throw new GuardError("POLICY", "Guesthouse action policy or schema changed");
    }
    if (!(isSearch ? searchSchema : quoteSchema).safeParse(action.inputSchema).success)
      throw new GuardError("SCHEMA", "Guesthouse input schema changed");
    // Native dispatch rechecks visibility, then runs ActionRegistry.prepare
    // and execute with the site's own validation, timeout and receipt handling.
    signal?.throwIfAborted();
    // The registry can change while the native tool table is being built.
    const current = actions.entries.get(ref);
    if (engine.top !== top || top.network !== network || top.manifest !== manifest ||
        current !== action || current.ref !== ref || current.name !== actionName ||
        current.base !== guesthouse || current.network !== networkName || current.effect !== "read" ||
        current.availability !== "local-only" || current.outputSchema !== undefined ||
        current.slyData.reads.length || current.slyData.writes.length ||
        !(isSearch ? searchSchema : quoteSchema).safeParse(current.inputSchema).success)
      throw new GuardError("SCHEMA", "Guesthouse contract changed before dispatch");
    const checkContext = () => {
      signal?.throwIfAborted();
      const published = manifest.networks?.[0];
      const liveTool = network.classifyTool(name);
      if (globalThis.location?.origin !== guesthouse || engine.top !== top || engine.actions !== actions ||
          top.network !== network || top.manifest !== manifest || top.base !== guesthouse ||
          network.name !== networkName || network.findFrontMan() !== front ||
          published?.name !== networkName || published.front_man !== front ||
          published.hocon !== "./tidewhistle_guesthouse.network.json" ||
          manifest.actions?.version !== 1 || manifest.actions.module !== "./site-actions.js" ||
          !manifest.actions.agentTools.includes(actionName) || !network.getAgentSpec(front)?.tools.includes(name) ||
          liveTool.kind !== "toolbox" || liveTool.spec?.toolbox !== name || liveTool.spec.args?.url)
        throw new GuardError("POLICY", "Guesthouse context changed before invocation");
    };
    checkContext();
    const pinned = pinnedActionRegistry(ActionRegistry, actions, ref, current,
      actionName as "search_rooms" | "quote_stay", checkContext);
    const receipt = await runner.dispatchToolCall({ ...ctx, actions: pinned }, entry, args, null, []);
    signal?.throwIfAborted();
    if (receipt?.action !== ref || receipt.status !== "succeeded") throw new Error("Guesthouse read failed");
    if (receipt.result?.ok === true &&
        Object.entries(args).some(([key, value]) => receipt.result[key] !== value))
      throw new GuardError("ARGUMENTS", "Guesthouse result arguments changed");
    const projected = projectRead(ref, args, receipt.result);
    if (!projected) throw new GuardError("SCHEMA", "Guesthouse result schema changed");
    return projected;
  };
}
