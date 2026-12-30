import { z } from "zod";

declare const __AGENTJIT_GUESTHOUSE_ORIGIN__: string | undefined;
declare const __AGENTJIT_TOURS_ORIGIN__: string | undefined;
declare const __AGENTJIT_PIZZA_ORIGIN__: string | undefined;

export const MAX_SPANS = 256;
export const MAX_DECISIONS = 64;
const maxChars = 512 * 1024;
const count = z.int().nonnegative();
const ms = z.number().nonnegative();
const spanId = z.string().regex(/^s\d{1,16}$/);

// A reviewed data projection for the pinned Tidewhistle example. A new site
// or a new payload needs its own review. Never serialize arbitrary tool data.
const guesthouseOrigin = typeof __AGENTJIT_GUESTHOUSE_ORIGIN__ === "undefined"
  ? (typeof process === "undefined" ? undefined : process.env.AGENTJIT_GUESTHOUSE_ORIGIN)
  : __AGENTJIT_GUESTHOUSE_ORIGIN__;
const toursOrigin = typeof __AGENTJIT_TOURS_ORIGIN__ === "undefined"
  ? (typeof process === "undefined" ? undefined : process.env.AGENTJIT_TOURS_ORIGIN)
  : __AGENTJIT_TOURS_ORIGIN__;
const pizzaOrigin = typeof __AGENTJIT_PIZZA_ORIGIN__ === "undefined"
  ? (typeof process === "undefined" ? undefined : process.env.AGENTJIT_PIZZA_ORIGIN)
  : __AGENTJIT_PIZZA_ORIGIN__;
export const guesthouse = guesthouseOrigin ?? "http://127.0.0.1:8080";
export const tours = toursOrigin ?? "http://localhost:8081";
export const pizza = pizzaOrigin ?? "http://localhost:8083";
export const searchRef = `${guesthouse}/tidewhistle_guesthouse#search_rooms` as const;
export const quoteRef = `${guesthouse}/tidewhistle_guesthouse#quote_stay` as const;
export const departuresRef = `${tours}/marrow_point_harbor_tours#find_departures` as const;
export const departuresArgs = z.strictObject({
  date: z.iso.date(), adults: count.max(50), children: count.max(50), under4s: count.max(50),
});
export const departureReceipt = z.strictObject({
  args: departuresArgs,
  result: z.strictObject({ departures: z.array(z.strictObject({
    tourId: z.string().min(1).max(80), time: z.string().regex(/^\d\d:\d\d$/),
    placesLeft: count, priceCents: count,
  })).max(100) }),
});
const site = z.enum([guesthouse, tours, pizza, "unrecognized"]);
export const toolName = z.enum([
  "website_search_rooms", "website_quote_stay", "website_get_guesthouse_state",
  "website_get_house_policies", "website_fill_booking_form", "website_look_up_booking",
  "website_place_booking", "website_cancel_booking", "marrow_point_harbor_tours", "tidewhistle_bookings",
  "little_oven_pizza", "tours_basket", "tours_reservations",
  "website_get_tours_state", "website_get_good_to_know", "website_find_departures",
  "website_get_restaurant_state",
  "render_cruse", "unrecognized",
]);
export const searchArgs = z.strictObject({
  checkIn: z.iso.date(), checkOut: z.iso.date(), guests: count.max(20),
});
export const roomId = z.enum(["harbor-view", "lantern", "garden", "net-loft"]);
export const quoteArgs = searchArgs.extend({ roomId });

// The starter formats USD with en-US grouping and exactly two fractional digits.
// Accept only that format and remove punctuation before converting to integers.
const money = /\$(?:0|[1-9]\d{0,2}(?:,\d{3})?)\.\d{2}/;
export const usdCents = z.string().regex(new RegExp("^" + money.source + "$"))
  .transform(value => Number(value.replace(/[$,.]/g, "")));
const searchPrice = z.string().regex(new RegExp(
  "^\\d{1,2} nights?: " + money.source + " with the cleaning fee and tourist tax$",
));
export function searchPriceCents(price: string): number {
  return usdCents.parse(searchPrice.parse(price).match(money)?.[0]);
}
const room = z.strictObject({
  roomId,
  sleeps: count.min(1).max(4),
  price: searchPrice,
});
const result = z.discriminatedUnion("ok", [
  z.strictObject({ ok: z.literal(true), freeRooms: z.array(room).max(4) }),
  z.strictObject({ ok: z.literal(false) }),
]);
export const search = z.strictObject({
  action: z.literal(searchRef),
  toolSchemaVersion: z.literal("tidewhistle.search_rooms/v1"),
  args: searchArgs,
  result,
});
export const quote = z.strictObject({
  action: z.literal(quoteRef),
  toolSchemaVersion: z.literal("tidewhistle.quote_stay/v1"),
  args: quoteArgs,
  result: z.discriminatedUnion("ok", [
    z.strictObject({ ok: z.literal(true), totalCents: count.max(99_999_999) }),
    z.strictObject({ ok: z.literal(false) }),
  ]),
});
export const usage = z.strictObject({
  prompt_tokens: count.optional(), completion_tokens: count.optional(), total_tokens: count.optional(),
}).refine(v => Object.values(v).some(n => n !== undefined));

const base = {
  id: spanId, parent: spanId, origin: site, startMs: ms, durationMs: ms,
  status: z.enum(["ok", "error", "steered"]),
};
const span = z.discriminatedUnion("kind", [
  z.strictObject({ ...base, kind: z.enum(["agent", "remote_call", "remote_fetch"]) }),
  z.strictObject({
    ...base, kind: z.literal("model_call"),
    mock: z.boolean().nullable(), usage: usage.optional(), httpStatus: z.int().min(100).max(599).optional(),
  }),
  z.strictObject({
    ...base, kind: z.literal("tool"), name: toolName,
    outcome: z.enum(["returned", "refused", "unknown", "cancelled", "error", "unobserved"]),
    search: search.optional(), quote: quote.optional(), departures: departureReceipt.optional(),
  }),
]);
const consent = z.strictObject({
  atMs: ms, origin: site, kind: z.enum(["network", "mcp-discover", "mcp-call", "action"]),
  decision: z.enum(["allow", "always", "decline", "invalid"]),
});
export const traceSchema = z.strictObject({
  version: z.literal(1), executionId: z.uuid(), runId: spanId,
  origin: z.enum([guesthouse, tours]), startedAt: count, durationMs: ms,
  status: z.enum(["ok", "error"]), modelCallCount: count,
  spans: z.array(span).max(MAX_SPANS), consent: z.array(consent).max(MAX_DECISIONS),
}).superRefine((trace, ctx) => {
  const ids = new Set([trace.runId]);
  let calls = 0;
  for (const s of trace.spans) {
    if (ids.has(s.id) || !ids.has(s.parent)) {
      ctx.addIssue({ code: "custom", message: "Invalid span lineage" });
    }
    ids.add(s.id);
    if (s.kind === "model_call") calls++;
    if (s.kind === "tool" && s.search &&
        (s.name !== "website_search_rooms" || s.origin !== guesthouse || s.status !== "ok" ||
         s.outcome !== (s.search.result.ok ? "returned" : "refused"))) {
      ctx.addIssue({ code: "custom", message: "Inconsistent room search" });
    }
    if (s.kind === "tool" && s.quote &&
        (s.name !== "website_quote_stay" || s.origin !== guesthouse || s.status !== "ok" ||
         s.outcome !== (s.quote.result.ok ? "returned" : "refused"))) {
      ctx.addIssue({ code: "custom", message: "Inconsistent stay quote" });
    }
    if (s.kind === "tool" && s.departures &&
        (s.name !== "website_find_departures" || s.origin !== tours || s.status !== "ok" || s.outcome !== "returned"))
      ctx.addIssue({ code: "custom", message: "Inconsistent departures" });
  }
  if (calls !== trace.modelCallCount) ctx.addIssue({ code: "custom", message: "Incorrect call count" });
});

export type Trace = z.infer<typeof traceSchema>;
export type Span = z.infer<typeof span>;
export type Search = z.infer<typeof search>;
export type Quote = z.infer<typeof quote>;

export function exportTrace(trace: Trace): string {
  const text = JSON.stringify(traceSchema.parse(trace));
  if (text.length > maxChars) throw new Error("Trace too large");
  return text;
}

export function importTrace(text: string): Trace {
  if (text.length > maxChars) throw new Error("Trace too large");
  return traceSchema.parse(JSON.parse(text));
}
