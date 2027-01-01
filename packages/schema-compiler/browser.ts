import { z } from "zod";
import { verifyNativeImplementation } from "../agentic-web-adapter/native-pins";
import { pinnedActionRegistry } from "../agentic-web-adapter/pinned-registry";
import { guesthouseReader } from "../agentic-web-adapter";
import { guesthouse, tours, pizza } from "../trace-recorder/schema";
import { demoCatalog, projectDepartures, projectGuesthouse, projectPizza } from "./catalog";
import { runProgram, type Permission } from "./index";

const description = z.string();
const ticket = (text: string) => z.strictObject({ type: z.literal("integer"), minimum: z.literal(0), maximum: z.literal(50), description: z.literal(text) });
const toursSchema = z.strictObject({
  type: z.literal("object"), additionalProperties: z.literal(false),
  required: z.tuple([z.literal("date"), z.literal("adults"), z.literal("children"), z.literal("under4s")]),
  properties: z.strictObject({
    adults: ticket("Adult tickets (16 and over), from the visitor."),
    children: ticket("Child tickets (4 to 15), from the visitor."),
    under4s: ticket("Free tickets for children under 4, from the visitor. They take no place."),
    date: z.strictObject({ type: z.literal("string"), format: z.literal("date"), description: z.literal("Trip date as YYYY-MM-DD, worked out from today in website_get_tours_state.") }),
  }),
});
type Runtime = typeof import("../../.upstream/agentic-web/examples/harbor_tours_agentified/runtime/index.js");
type Runner = typeof import("../../.upstream/agentic-web/examples/harbor_tours_agentified/runtime/runner.js");
type PizzaRuntime = typeof import("../../.upstream/agentic-web/examples/marrow_point_pizza_agentified/runtime/index.js");
type PizzaRunner = typeof import("../../.upstream/agentic-web/examples/marrow_point_pizza_agentified/runtime/runner.js");

export async function readTours(engine: unknown, args: unknown, signal?: AbortSignal) {
  if (location.origin !== tours) throw new Error("Unexpected Tours origin");
  const entryUrl = tours + "/runtime/index.js";
  const runnerUrl = tours + "/runtime/runner.js";
  const [{ Engine, ActionRegistry }, runner]: [Runtime, Runner] = await Promise.all([import(entryUrl), import(runnerUrl)]);
  signal?.throwIfAborted();
  if (!(engine instanceof Engine) || !engine.top?.network || !(engine.actions instanceof ActionRegistry)) throw new Error("Missing Tours runtime");
  const { top, actions, trace } = engine;
  const { base, manifest, network } = top;
  const publication = manifest.networks?.[0];
  const name = "website_find_departures", ref = tours + "/marrow_point_harbor_tours#find_departures";
  if (base !== tours || network.name !== "marrow_point_harbor_tours" ||
      network.findFrontMan() !== "harbor_tours_assistant" ||
      publication?.name !== network.name || publication.front_man !== "harbor_tours_assistant" ||
      publication.hocon !== "./marrow_point_harbor_tours.network.json" ||
      manifest.actions?.version !== 1 || manifest.actions.module !== "./site-actions.js" ||
      !manifest.actions.agentTools.includes("find_departures") ||
      !network.getAgentSpec("harbor_tours_assistant")?.tools.includes(name))
    throw new Error("Tours manifest changed");
  const tool = network.classifyTool(name);
  const action = actions.entries.get(ref);
  if (tool.kind !== "toolbox" || tool.spec?.toolbox !== name || tool.spec.args?.url ||
      action?.ref !== ref || action.name !== "find_departures" || action.base !== tours ||
      action.network !== network.name || action.effect !== "read" || action.availability !== "local-only" ||
      action.outputSchema !== undefined || action.slyData.reads.length || action.slyData.writes.length ||
      !toursSchema.safeParse(action.inputSchema).success) throw new Error("Tours read policy changed");
  const ctx = { baseOrigin: base, network, manifest, actions, trace, isTop: true, slyData: {} };
  const { toolByName } = await runner.buildToolTable(ctx, { tools: [name] }, [], null);
  const entry = toolByName.get(name);
  if (entry?.kind !== "website" || entry.ref !== ref) throw new Error("Tours tool unavailable");
  const parsed = demoCatalog.website_find_departures!.args.parse(args) as { date: string };
  signal?.throwIfAborted();
  const current = actions.entries.get(ref);
  if (engine.top !== top || top.network !== network || top.manifest !== manifest || current !== action ||
      current.ref !== ref || current.name !== "find_departures" || current.base !== tours ||
      current.network !== "marrow_point_harbor_tours" || current.effect !== "read" ||
      current.availability !== "local-only" || current.outputSchema !== undefined ||
      current.slyData.reads.length || current.slyData.writes.length || !toursSchema.safeParse(current.inputSchema).success)
    throw new Error("Tours contract changed before dispatch");
  verifyNativeImplementation("find_departures", current);
  const checkContext = () => {
    signal?.throwIfAborted();
    const pub = manifest.networks?.[0], live = network.classifyTool(name);
    if (location.origin !== tours || engine.top !== top || engine.actions !== actions || top.network !== network ||
        top.manifest !== manifest || top.base !== tours || network.name !== "marrow_point_harbor_tours" ||
        network.findFrontMan() !== "harbor_tours_assistant" || pub?.name !== network.name ||
        pub.front_man !== "harbor_tours_assistant" || pub.hocon !== "./marrow_point_harbor_tours.network.json" ||
        manifest.actions?.version !== 1 || manifest.actions.module !== "./site-actions.js" ||
        !manifest.actions.agentTools.includes("find_departures") || !network.getAgentSpec("harbor_tours_assistant")?.tools.includes(name) ||
        live.kind !== "toolbox" || live.spec?.toolbox !== name || live.spec.args?.url) throw new Error("Tours context changed");
  };
  checkContext();
  const pinned = pinnedActionRegistry(ActionRegistry, actions, ref, current, "find_departures", checkContext);
  const receipt = await runner.dispatchToolCall({ ...ctx, actions: pinned }, entry, parsed, null, []);
  signal?.throwIfAborted();
  if (receipt?.action !== ref || receipt.status !== "succeeded") throw new Error("Tours read failed");
  return projectDepartures(receipt.result, parsed.date);
}

export async function readPizza(engine: unknown, args: unknown, signal?: AbortSignal) {
  if (location.origin !== pizza) throw new Error("Unexpected Pizza origin");
  const entryUrl = pizza + "/runtime/index.js";
  const runnerUrl = pizza + "/runtime/runner.js";
  const [{ Engine, ActionRegistry }, runner]: [PizzaRuntime, PizzaRunner] = await Promise.all([import(entryUrl), import(runnerUrl)]);
  signal?.throwIfAborted();
  if (!(engine instanceof Engine) || !engine.top?.network || !(engine.actions instanceof ActionRegistry)) throw new Error("Missing Pizza runtime");
  const { top, actions, trace } = engine;
  const { base, manifest, network } = top;
  const publication = manifest.networks?.[0];
  const name = "website_get_restaurant_state", ref = pizza + "/little_oven_pizza#get_restaurant_state";
  if (base !== pizza || network.name !== "little_oven_pizza" ||
      network.findFrontMan() !== "little_oven_assistant" ||
      publication?.name !== network.name || publication.front_man !== "little_oven_assistant" ||
      publication.hocon !== "./little_oven_pizza.network.json" ||
      manifest.actions?.version !== 1 || manifest.actions.module !== "./site-actions.js" ||
      !manifest.actions.agentTools.includes("get_restaurant_state") ||
      !network.getAgentSpec("little_oven_assistant")?.tools.includes(name))
    throw new Error("Pizza manifest changed");
  const classified = network.classifyTool(name);
  const action = actions.entries.get(ref);
  const schema = z.strictObject({ type: z.literal("object"), properties: z.strictObject({}), additionalProperties: z.literal(false) });
  if (classified.kind !== "toolbox" || classified.spec?.toolbox !== name || classified.spec.args?.url ||
      action?.ref !== ref || action.name !== "get_restaurant_state" || action.base !== pizza ||
      action.network !== network.name || action.effect !== "read" || action.availability !== "local-only" ||
      action.outputSchema !== undefined || action.slyData.reads.length || action.slyData.writes.length ||
      !schema.safeParse(action.inputSchema).success) throw new Error("Pizza read policy changed");
  const ctx = { baseOrigin: base, network, manifest, actions, trace, isTop: true, slyData: {} };
  const { toolByName } = await runner.buildToolTable(ctx, { tools: [name] }, [], null);
  const entry = toolByName.get(name);
  if (entry?.kind !== "website" || entry.ref !== ref) throw new Error("Pizza tool unavailable");
  const parsed = demoCatalog.website_get_restaurant_state!.args.parse(args);
  signal?.throwIfAborted();
  const current = actions.entries.get(ref);
  if (engine.top !== top || top.network !== network || top.manifest !== manifest || current !== action ||
      current.ref !== ref || current.name !== "get_restaurant_state" || current.base !== pizza ||
      current.network !== "little_oven_pizza" || current.effect !== "read" ||
      current.availability !== "local-only" || current.outputSchema !== undefined ||
      current.slyData.reads.length || current.slyData.writes.length || !schema.safeParse(current.inputSchema).success)
    throw new Error("Pizza contract changed before dispatch");
  verifyNativeImplementation("get_restaurant_state", current);
  const checkContext = () => {
    signal?.throwIfAborted();
    const pub = manifest.networks?.[0], live = network.classifyTool(name);
    if (location.origin !== pizza || engine.top !== top || engine.actions !== actions || top.network !== network ||
        top.manifest !== manifest || top.base !== pizza || network.name !== "little_oven_pizza" ||
        network.findFrontMan() !== "little_oven_assistant" || pub?.name !== network.name ||
        pub.front_man !== "little_oven_assistant" || pub.hocon !== "./little_oven_pizza.network.json" ||
        manifest.actions?.version !== 1 || manifest.actions.module !== "./site-actions.js" ||
        !manifest.actions.agentTools.includes("get_restaurant_state") || !network.getAgentSpec("little_oven_assistant")?.tools.includes(name) ||
        live.kind !== "toolbox" || live.spec?.toolbox !== name || live.spec.args?.url) throw new Error("Pizza context changed");
  };
  checkContext();
  const pinned = pinnedActionRegistry(ActionRegistry, actions, ref, current, "get_restaurant_state", checkContext);
  const receipt = await runner.dispatchToolCall({ ...ctx, actions: pinned }, entry, parsed, null, []);
  signal?.throwIfAborted();
  if (receipt?.action !== ref || receipt.status !== "succeeded") throw new Error("Pizza read failed");
  return projectPizza(receipt.result);
}

// Explicit host entry point. Permission is requested for every call; it must
// reflect the user's actual authorization. No write or remote tool is exposed.
export function executeSchemaProgram(program: unknown, input: unknown, engine: unknown,
  permit: Permission, signal?: AbortSignal) {
  return runProgram(program, input, demoCatalog, async (tool, origin) => {
    signal?.throwIfAborted();
    if (origin !== location.origin) throw new Error("Cross-origin dispatch requires a separate consent aware host");
    const approved = await permit(tool, origin);
    signal?.throwIfAborted();
    return approved;
  }, async (tool, args, origin) => {
    if (origin === guesthouse) {
      const name = z.enum(["website_search_rooms", "website_quote_stay"]).parse(tool);
      return projectGuesthouse(await guesthouseReader(engine, signal)(name, args as never));
    }
    if (origin === tours && tool === "website_find_departures") return readTours(engine, args, signal);
    if (origin === pizza && tool === "website_get_restaurant_state") return readPizza(engine, args, signal);
    throw new Error("Unsupported native tool");
  });
}
