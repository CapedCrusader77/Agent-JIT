import { guesthouse, quote, usdCents, type Quote } from "../trace-recorder/schema";
import { entryUrl, quoteSchema } from "./index";

type Runtime = typeof import("../../.upstream/agentic-web/examples/guesthouse_agentified/runtime/index.js");
type Outcome = "filled" | "declined" | "unknown" | "refused";
const networkName = "tidewhistle_guesthouse";
const front = "tidewhistle_assistant";
const name = "fill_booking_form";
const tool = "website_fill_booking_form";
const ref = guesthouse + "/" + networkName + "#" + name;

// Separate user-initiated handoff. No workflow instruction can invoke a write.
export async function prepareForm(engine: unknown, input: Quote, signal: AbortSignal): Promise<Outcome> {
  let approved = false;
  try {
    const stay = quote.safeParse(input).data;
    if (!stay?.result.ok || signal.aborted || globalThis.location?.origin !== guesthouse) return "refused";
    const { Engine, ActionRegistry }: Runtime = await import(entryUrl);
    if (!(engine instanceof Engine) || !engine.top?.network || !(engine.actions instanceof ActionRegistry) ||
        typeof engine.onActionConfirm !== "function" || typeof engine.onConsent !== "function") return "refused";
    const { top, actions, onActionConfirm } = engine;
    const { network, manifest } = top;
    const entry = actions.entries.get(ref);
    if (!entry || typeof entry.execute !== "function") return "refused";
    const { execute, description } = entry;

    // Re-read the live policy after the dialog. Replacing the registry,
    // action, handler, network or review hook invalidates this proposal.
    const available = () => {
      const published = manifest.networks?.[0];
      const tools = network.getAgentSpec(front)?.tools;
      const resolved = network.classifyTool(tool);
      return !signal.aborted && location.origin === guesthouse &&
        engine.top === top && top.network === network && top.manifest === manifest && top.base === guesthouse &&
        network.name === networkName && network.findFrontMan() === front &&
        published?.name === networkName && published.front_man === front &&
        published.hocon === "./tidewhistle_guesthouse.network.json" &&
        manifest.actions?.version === 1 && manifest.actions.module === "./site-actions.js" &&
        Array.isArray(manifest.actions.agentTools) && manifest.actions.agentTools.includes(name) &&
        Array.isArray(tools) && tools.includes(tool) && resolved.kind === "toolbox" &&
        resolved.spec?.toolbox === tool && !resolved.spec.args?.url &&
        engine.onActionConfirm === onActionConfirm && engine.actions === actions &&
        actions.entries.get(ref) === entry && entry.execute === execute && entry.description === description &&
        entry.ref === ref && entry.name === name && entry.base === guesthouse && entry.network === networkName &&
        entry.availability === "local-only" && entry.effect === "write" &&
        !entry.slyData.reads.length && !entry.slyData.writes.length &&
        entry.outputSchema === undefined && quoteSchema.safeParse(entry.inputSchema).success;
    };
    if (!available()) return "refused";
    // Empty extras are explicit so the visitor sees the draft will clear them.
    const args = { ...stay.args, extras: [] };
    const plan = actions.prepare({ kind: "action", action: ref, arguments: args });
    const item = plan[0];
    if (plan.length !== 1 || item?.entry !== entry || JSON.stringify(item.args) !== JSON.stringify(args))
      return "refused";
    Object.freeze(item.args.extras);
    Object.freeze(item.args);
    item.entry = Object.freeze({ ...entry });
    Object.freeze(item);
    Object.freeze(plan);

    const proposal = JSON.stringify([{ action: name, description, origin: guesthouse, effect: "write", arguments: args }]);
    const id = crypto.randomUUID();
    let declined = false;
    const receipts = await actions.execute(plan, async (items: unknown[]) => {
      const unchanged = () => available() && JSON.stringify(items) === proposal;
      if (approved || !unchanged()) return false;
      const review = onActionConfirm as (items: unknown[]) => Promise<boolean>;
      const answer = await engine.askVisitor(() => unchanged() && review.call(engine, items));
      if (!unchanged()) return false;
      declined = answer === false;
      approved = answer === true;
      return approved;
    }, id);
    if (!approved) return declined ? "declined" : "refused";
    const receipt = receipts?.[0];
    if (receipts?.length !== 1 || receipt?.action !== ref || receipt.requestId !== id + ":0" ||
        receipt.status !== "succeeded" || !("result" in receipt)) return "unknown";
    if (receipt.result?.ok === false) return "refused";
    const form = receipt.result?.bookingForm;
    if (receipt.result?.ok !== true || !form || !Array.isArray(form.extras) || form.extras.length ||
        Object.entries(stay.args).some(([key, value]) => form[key] !== value) ||
        usdCents.safeParse(form.total).data !== stay.result.totalCents) return "unknown";
    return "filled";
  } catch {
    // A failed or malformed receipt can follow a successful write. Never retry.
    return approved ? "unknown" : "refused";
  }
}
