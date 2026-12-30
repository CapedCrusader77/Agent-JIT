import { z } from "zod";
import { guesthouse, tours, pizza, searchPriceCents, usdCents, type Search, type Quote } from "../trace-recorder/schema";
import type { Catalog } from "./index";

const date = z.iso.date();
const count = z.int().min(0).max(50);
const stay = { checkIn: date, checkOut: date, guests: z.int().min(1).max(4) };
const room = z.enum(["harbor-view", "lantern", "garden", "net-loft"]);
const rooms = z.array(z.strictObject({ roomId: room, priceCents: z.int().nonnegative(), sleeps: z.int().min(1).max(4) })).max(4);
const party = { date, adults: count, children: count, under4s: count };
const departures = z.array(z.strictObject({
  tourId: z.string().min(1).max(80), time: z.string().regex(/^\d\d:\d\d$/),
  placesLeft: z.int().nonnegative(), priceCents: z.int().nonnegative(),
})).max(100);
const pizzaId = z.enum(["margherita", "pepperoni", "garden", "vegan"]);
const menu = z.array(z.strictObject({ id: pizzaId, priceCents: z.int().nonnegative() })).min(1).max(16);

// Reviewed projections, not executable workflows. Effects and destinations are
// controlled by the host. A changed upstream schema needs another review.
export const demoCatalog: Catalog = {
  website_search_rooms: {
    origin: guesthouse, effect: "read", args: z.strictObject(stay).refine(a => {
      const nights = (Date.parse(a.checkOut) - Date.parse(a.checkIn)) / 86400000;
      return nights >= 1 && nights <= 14;
    }),
    result: z.strictObject({ rooms }),
    lists: { rooms: { numeric: ["priceCents", "sleeps"], fields: ["roomId", "priceCents", "sleeps"] } },
  },
  website_quote_stay: {
    origin: guesthouse, effect: "read", args: z.strictObject({ ...stay, roomId: room }),
    result: z.strictObject({ totalCents: z.int().nonnegative() }),
    validateArgs(args, previous) {
      const a = z.strictObject({ ...stay, roomId: room }).parse(args);
      const last = previous.at(-1);
      if (last?.tool !== "website_search_rooms") throw new Error("Quote requires a fresh search");
      const searchArgs = z.strictObject(stay).parse(last.args);
      const found = z.strictObject({ rooms }).parse(last.result).rooms.filter(r => r.roomId === a.roomId);
      if (Object.entries(searchArgs).some(([k, v]) => a[k as keyof typeof a] !== v) || found.length !== 1)
        throw new Error("Quote does not match search");
    },
    validate(args, result, previous) {
      const a = z.strictObject({ ...stay, roomId: room }).parse(args);
      const found = z.strictObject({ rooms }).parse(previous.at(-1)!.result).rooms.find(r => r.roomId === a.roomId);
      if (!found || z.strictObject({ totalCents: z.int() }).parse(result).totalCents !== found.priceCents)
        throw new Error("Quote changed or does not match search");
    },
  },
  website_find_departures: {
    origin: tours, effect: "read", args: z.strictObject(party),
    result: z.strictObject({ departures }),
    lists: { departures: { numeric: ["priceCents", "placesLeft"], fields: ["tourId", "time", "priceCents", "placesLeft"] } },
  },
  website_get_restaurant_state: {
    origin: pizza, effect: "read", args: z.strictObject({}),
    result: z.strictObject({ menu }),
    lists: { menu: { numeric: ["priceCents"], fields: ["id", "priceCents"] } },
  },
};

export function projectGuesthouse(receipt: Search | Quote) {
  if (!receipt.result.ok) throw new Error("Guesthouse refused read");
  if ("freeRooms" in receipt.result) {
    const ids = new Set<string>();
    const nights = (Date.parse(receipt.args.checkOut) - Date.parse(receipt.args.checkIn)) / 86400000;
    return { rooms: receipt.result.freeRooms.map(r => {
      if (ids.has(r.roomId) || r.sleeps < receipt.args.guests || Number.parseInt(r.price, 10) !== nights)
        throw new Error("Inconsistent inventory");
      ids.add(r.roomId);
      return { roomId: r.roomId, sleeps: r.sleeps, priceCents: searchPriceCents(r.price) };
    }) };
  }
  return { totalCents: receipt.result.totalCents };
}

// The site reports unfit departures with a problem and a null price. Only
// quoted, fitting departures are eligible. The site does not check ages.
export function projectDepartures(raw: unknown, date: string) {
  const row = z.object({
    ok: z.literal(true), date: z.literal(date),
    departures: z.array(z.object({
      tourId: z.string(), time: z.string(), placesLeft: z.int().nonnegative(),
      problem: z.string().nullable(), price: z.unknown(),
    })).max(100),
  }).parse(raw);
  const seen = new Set<string>();
  return demoCatalog.website_find_departures!.result.parse({
    departures: row.departures.flatMap(d => {
      if (d.problem || d.price == null) return [];
      const price = z.object({ total: z.string() }).parse(d.price);
      const id = d.tourId + "/" + d.time;
      if (seen.has(id)) throw new Error("Duplicate departure");
      seen.add(id);
      return [{ tourId: d.tourId, time: d.time, placesLeft: d.placesLeft, priceCents: usdCents.parse(price.total) }];
    }),
  });
}

// Project only reviewed menu identity and price data. Cart, order and page facts
// are deliberately excluded from compiled read results.
export function projectPizza(raw: unknown) {
  const row = z.object({ menu: z.array(z.strictObject({
    id: pizzaId, name: z.string().min(1).max(120), price: z.string(),
    ingredients: z.string().max(500), dietary: z.string().max(120), allergens: z.string().max(120),
  })).min(1).max(16) }).parse(raw);
  const seen = new Set<string>();
  return demoCatalog.website_get_restaurant_state!.result.parse({
    menu: row.menu.map(item => {
      if (seen.has(item.id)) throw new Error("Duplicate menu item");
      seen.add(item.id);
      return { id: item.id, priceCents: usdCents.parse(item.price) };
    }),
  });
}
