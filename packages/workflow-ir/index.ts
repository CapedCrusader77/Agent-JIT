import { z } from "zod";
import { guesthouse, quoteRef, searchRef } from "../trace-recorder/schema";

// The tuple grammar gives each variable a single definition, before every
// use. Neither tool names, URLs nor property expressions are executable.
const key = z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,39}$/)
  .refine(k => k !== "constructor" && k !== "prototype");
const path = z.array(z.union([key, z.int().min(0).max(7)])).min(1).max(5);
const integer = z.int().min(1).max(20);
const date = z.iso.date();
const input = z.strictObject({ source: z.literal("input"), path });
const literalDate = z.strictObject({ source: z.literal("constant"), value: date });
const literalCount = z.strictObject({ source: z.literal("constant"), value: integer });
const offset = z.strictObject({ source: z.literal("dateOffset"), datePath: path, daysPath: path });
export const bindingSchema = z.strictObject({
  checkIn: z.union([input, literalDate]),
  checkOut: z.union([input, literalDate, offset]),
  guests: z.union([input, literalCount]),
});
const searchCall = z.strictObject({
  op: z.literal("TOOL_CALL"), id: z.literal("search"),
  tool: z.literal("website_search_rooms"), action: z.literal(searchRef),
  toolSchemaVersion: z.literal("tidewhistle.search_rooms/v1"),
  args: bindingSchema,
});
const select = z.strictObject({
  op: z.enum(["ARG_MIN", "ARG_MAX"]), id: z.literal("choice"),
  from: z.literal("search"), field: z.literal("freeRooms"),
  by: z.enum(["priceCents", "sleeps"]), ties: z.literal("reject"),
});
const field = z.strictObject({
  op: z.literal("GET_FIELD"), id: z.literal("room"), from: z.literal("choice"), field: z.literal("roomId"),
});
const quoteCall = z.strictObject({
  op: z.literal("TOOL_CALL"), id: z.literal("quote"),
  tool: z.literal("website_quote_stay"), action: z.literal(quoteRef),
  toolSchemaVersion: z.literal("tidewhistle.quote_stay/v1"),
  args: z.strictObject({ stayFrom: z.literal("search.args"), roomIdFrom: z.literal("room") }),
});
const result = <T extends "search" | "quote">(from: T) =>
  z.strictObject({ op: z.literal("RETURN"), from: z.literal(from) });

export const workflowSchema = z.strictObject({
  version: z.literal(1), origin: z.literal(guesthouse),
  steps: z.union([
    z.tuple([searchCall, result("search")]),
    z.tuple([searchCall, select, field, quoteCall, result("quote")]),
  ]),
});
export type Workflow = z.infer<typeof workflowSchema>;
export type Bindings = z.infer<typeof bindingSchema>;
export type Selection = z.infer<typeof select>;
export type Rule = Pick<Selection, "op" | "by">;
export type Path = z.infer<typeof path>;
export type Leaf = { path: Path; value: string | number };

export function importWorkflow(json: string): Workflow {
  if (json.length > 8192) throw new Error("Oversized workflow");
  return workflowSchema.parse(JSON.parse(json));
}

export function exportWorkflow(workflow: Workflow): string {
  return JSON.stringify(workflowSchema.parse(workflow));
}

// Inputs are separately supplied typed task data. Do not infer them from
// the arguments to be predicted, or read prompts from the native trace.
export function flattenInput(value: unknown): Leaf[] {
  const leaves: Leaf[] = [];
  function visit(item: unknown, at: Path) {
    if (at.length > 5 || leaves.length >= 8) throw new Error("Input bounds exceeded");
    if (typeof item === "string" || typeof item === "number") {
      leaves.push({ path: path.parse(at), value: typeof item === "string" ? date.parse(item) : integer.parse(item) });
      return;
    }
    const array = Array.isArray(item);
    if (!item || typeof item !== "object" || (array ? !at.length : Object.getPrototypeOf(item) !== Object.prototype))
      throw new Error("Expected a JSON input object");
    const keys = Object.keys(item).sort();
    if (!keys.length || keys.length > 8 || (array && item.length !== keys.length))
      throw new Error("Expected bounded, nonempty input fields");
    for (const [i, name] of keys.entries()) {
      const property = Object.getOwnPropertyDescriptor(item, name);
      if (!property || !("value" in property) || (array && name !== String(i)))
        throw new Error("Unsafe input field");
      visit(property.value, [...at, array ? i : key.parse(name)]);
    }
  }
  visit(value, []);
  return leaves;
}

export function addDays(start: string, nights: number): string {
  const d = new Date(start + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + nights);
  return d.toISOString().slice(0, 10);
}

export function resolveArgs(bindings: Bindings, value: unknown) {
  const leaves = new Map(flattenInput(value).map(l => [JSON.stringify(l.path), l.value]));
  const used = new Set<string>();
  function read(p: Path) {
    const id = JSON.stringify(p);
    used.add(id);
    const item = leaves.get(id);
    if (item === undefined) throw new Error("Missing input " + id);
    return item;
  }
  function resolve(b: Bindings[keyof Bindings]) {
    if (b.source === "constant") return b.value;
    if (b.source === "input") return read(b.path);
    return addDays(date.parse(read(b.datePath)), integer.parse(read(b.daysPath)));
  }
  const args = {
    checkIn: date.parse(resolve(bindings.checkIn)),
    checkOut: date.parse(resolve(bindings.checkOut)),
    guests: integer.parse(resolve(bindings.guests)),
  };
  if (used.size !== leaves.size) throw new Error("Unexpected or unused input field");
  const nights = (Date.parse(args.checkOut) - Date.parse(args.checkIn)) / 86400000;
  if (nights < 1 || nights > 14 || args.guests > 4) throw new Error("Stay outside guesthouse limits");
  return args;
}
