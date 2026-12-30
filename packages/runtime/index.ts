import { quote, search, searchPriceCents, type Search, type Quote } from "../trace-recorder/schema";
import { resolveArgs, workflowSchema, type Rule } from "../workflow-ir";

export type Read = Search | Quote;
export type Reader = (
  name: "website_search_rooms" | "website_quote_stay", args: Read["args"],
) => Promise<Read>;

export class GuardError extends Error {
  constructor(readonly code: "EMPTY" | "AMBIGUOUS" | "PRICE_CHANGED" | "INVALID_INVENTORY" |
    "SCHEMA" | "POLICY" | "ARGUMENTS" | "REFUSED" | "READ_FAILED", message: string) {
    super(message);
  }
}

export function inventory(read: Search) {
  const { checkIn, checkOut, guests } = read.args;
  const nights = (Date.parse(checkOut) - Date.parse(checkIn)) / 86400000;
  if (!read.result.ok) throw new GuardError("REFUSED", "Guesthouse refused this search");
  if (!read.result.freeRooms.length) throw new GuardError("EMPTY", "Guesthouse returned an empty room search");
  const seen = new Set<string>();
  return read.result.freeRooms.map(room => {
    if (seen.has(room.roomId) || room.sleeps < guests || Number.parseInt(room.price, 10) !== nights)
      throw new GuardError("INVALID_INVENTORY", "Inconsistent room inventory");
    seen.add(room.roomId);
    return { ...room, priceCents: searchPriceCents(room.price) };
  });
}

export type Rooms = ReturnType<typeof inventory>;

export function winners(rooms: Rooms, rule: Rule) {
  const values = rooms.map(room => room[rule.by]);
  const target = rule.op === "ARG_MIN" ? Math.min(...values) : Math.max(...values);
  return rooms.filter(room => room[rule.by] === target);
}

function sameStay(a: Search["args"], b: Search["args"]) {
  return a.checkIn === b.checkIn && a.checkOut === b.checkOut && a.guests === b.guests;
}

// Only the two statically checked instruction sequences in workflowSchema
// can reach dispatch. A reader is a capability supplied by the host, never
// deserialized from workflow data. The runtime has no model or retry path.
export type StepEvent = { step: string; op: string; phase: "start" | "ok" };
export async function runWorkflow(program: unknown, input: unknown, read: Reader,
  observe: (event: StepEvent) => void = () => {}): Promise<Read> {
  const { steps } = workflowSchema.parse(program);
  const args = resolveArgs(steps[0].args, input);
  const values: {
    search?: Search; rooms?: Rooms; choice?: Rooms[number];
    room?: Quote["args"]["roomId"]; quote?: Quote;
  } = {};
  for (const instruction of steps) {
    const op = instruction.op;
    const step = "id" in instruction ? instruction.id : "return";
    observe({ step, op, phase: "start" });
    switch (instruction.op) {
      case "TOOL_CALL": {
        if (instruction.id === "search") {
          const first = search.parse(await read(instruction.tool, { ...args }));
          if (!sameStay(first.args, args)) throw new GuardError("ARGUMENTS", "Search arguments mismatch");
          values.search = first;
          values.rooms = inventory(first);
        } else {
          const roomId = values[instruction.args.roomIdFrom]!;
          const next = quote.parse(await read(instruction.tool, { ...values.search!.args, roomId }));
          if (!sameStay(next.args, args) || next.args.roomId !== roomId)
            throw new GuardError("ARGUMENTS", "Quote arguments mismatch");
          if (!next.result.ok) throw new GuardError("REFUSED", "Guesthouse refused the quote");
          if (next.result.totalCents !== values.choice!.priceCents)
            throw new GuardError("PRICE_CHANGED", "The room price changed before quoting");
          values.quote = next;
        }
        break;
      }
      case "ARG_MIN": case "ARG_MAX": {
        const best = winners(values.rooms!, instruction);
        if (best.length !== 1) throw new GuardError("AMBIGUOUS", "Ambiguous room selection");
        values.choice = best[0]!;
        break;
      }
      case "GET_FIELD":
        values.room = values[instruction.from]![instruction.field];
        break;
      case "RETURN":
        observe({ step, op, phase: "ok" });
        return values[instruction.from]!;
    }
    observe({ step, op, phase: "ok" });
  }
  throw new Error("Missing RETURN");
}
