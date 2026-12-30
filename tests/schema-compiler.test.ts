import { describe, expect, it, vi } from "vitest";
import { compileProgram, runProgram, type Evidence } from "../packages/schema-compiler";
import { demoCatalog, projectDepartures, projectGuesthouse, projectPizza } from "../packages/schema-compiler/catalog";
import { stayEvidence as stay } from "../benchmarks/schema-fixtures";
import { pizzaExamples } from "../examples/pizza-training";

function tour(i: number): Evidence {
  const date = `2035-06-0${i + 1}`;
  const departures = [
    { tourId: "a", time: "09:00", placesLeft: 4, priceCents: 3000 + i * 10 },
    { tourId: "b", time: "11:00", placesLeft: 9, priceCents: 5000 - i * 40 },
    { tourId: "c", time: "15:00", placesLeft: 2, priceCents: 2000 + i * 500 },
  ];
  const best = [...departures].sort((a, b) => a.priceCents - b.priceCents)[0]!;
  return { id: "tour" + i, input: { day: date, people: i + 1 }, status: "ok", consent: [],
    calls: [{ tool: "website_find_departures", args: { date, adults: i + 1, children: 0, under4s: 0 },
      result: { departures } }], output: best.tourId };
}
describe("schema driven compiler", () => {
  it("infers a dependent call from the room schemas", async () => {
    const rows = Array.from({ length: 8 }, (_, i) => stay(i));
    const p = await compileProgram(rows.slice(0, 6), rows.slice(6), demoCatalog);
    expect(p.steps.map(s => s.op)).toEqual(["call", "select", "call"]);
    expect(p.output.kind).toBe("call");
    const result = await runProgram(p, rows[7]!.input, demoCatalog, async () => true, async tool =>
      rows[7]!.calls.find(c => c.tool === tool)!.result);
    expect(result).toEqual(rows[7]!.output);
  });
  it("infers a different family and output without a hand written workflow", async () => {
    // Four rows distinguish minimum price from maximum capacity and fixed IDs.
    const rows = Array.from({ length: 5 }, (_, i) => tour(i));
    const p = await compileProgram(rows.slice(0, 4), rows.slice(4), demoCatalog);
    expect(p.steps.map(s => s.op)).toEqual(["call", "select"]);
    expect(p.output).toEqual({ kind: "selection", index: 1, field: "tourId" });
    const dispatch = vi.fn(async () => rows[4]!.calls[0]!.result);
    await expect(runProgram(p, rows[4]!.input, demoCatalog, async () => false, dispatch)).rejects.toThrow("Permission");
    expect(dispatch).not.toHaveBeenCalled();
    expect(await runProgram(p, rows[4]!.input, demoCatalog, async () => true, dispatch)).toBe(rows[4]!.output);
  });
  it("infers a no-input pizza menu selection across changed independent examples", async () => {
    const rows = pizzaExamples();
    const program = await compileProgram(rows.slice(0, 4), rows.slice(4), demoCatalog);
    expect(program.steps).toEqual([
      { op: "call", tool: "website_get_restaurant_state", args: {} },
      { op: "select", call: 0, list: "menu", by: "priceCents", mode: "min", tieField: "id" },
    ]);
    const latest = { menu: [
      { id: "margherita", priceCents: 1450 }, { id: "pepperoni", priceCents: 1390 },
      { id: "garden", priceCents: 1350 }, { id: "vegan", priceCents: 1500 },
    ] };
    const dispatch = vi.fn(async () => latest);
    expect(await runProgram(program, {}, demoCatalog, async () => true, dispatch)).toBe("garden");
    expect(dispatch).toHaveBeenCalledWith("website_get_restaurant_state", {}, "http://localhost:8083");
  });
  it("rejects consent traces, changed holdouts, writes and ties", async () => {
    const rows = Array.from({ length: 5 }, (_, i) => tour(i));
    await expect(compileProgram(rows.slice(0, 4), [{ ...rows[4]!, consent: ["declined"] }], demoCatalog)).rejects.toThrow();
    await expect(compileProgram(rows.slice(0, 4), [{ ...rows[4]!, output: "wrong" }], demoCatalog)).rejects.toThrow();
    const p = await compileProgram(rows.slice(0, 4), rows.slice(4), demoCatalog);
    await expect(runProgram(p, rows[4]!.input, { ...demoCatalog, website_find_departures: {
      ...demoCatalog.website_find_departures!, effect: "write",
    } }, async () => true, async () => ({}))).rejects.toThrow("authorized read");
    const result = { departures: ["a", "b"].map(tourId => ({ tourId, time: "09:00", placesLeft: 2, priceCents: 100 })) };
    await expect(runProgram(p, rows[4]!.input, demoCatalog, async () => true, async () => result)).rejects.toThrow("Ambiguous");
  });
  it("rejects a quote without a matching fresh search before permission or dispatch", async () => {
    const args = stay(0).calls[1]!.args as { checkIn: string; checkOut: string; guests: number; roomId: string };
    const program = { version: 2, steps: [{ op: "call", tool: "website_quote_stay", args: {
      checkIn: { source: "input", path: ["start"] },
      checkOut: { source: "constant", value: args.checkOut },
      guests: { source: "constant", value: args.guests },
      roomId: { source: "constant", value: args.roomId },
    } }], output: { kind: "call", index: 0 } };
    const permit = vi.fn(async () => true);
    const dispatch = vi.fn(async () => ({}));
    await expect(runProgram(program, { start: args.checkIn }, demoCatalog, permit, dispatch)).rejects.toThrow("fresh search");
    expect(permit).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });
  it("projects only fitting departures and rejects malformed prices", () => {
    expect(projectDepartures({ ok: true, date: "2035-06-01", departures: [
      { tourId: "a", time: "09:00", placesLeft: 2, problem: null, price: { total: "$12.00" } },
      { tourId: "b", time: "10:00", placesLeft: 0, problem: "Full", price: null },
    ] }, "2035-06-01")).toEqual({ departures: [{ tourId: "a", time: "09:00", placesLeft: 2, priceCents: 1200 }] });
    expect(() => projectDepartures({ ok: true, date: "2035-06-01", departures: [
      { tourId: "a", time: "09:00", placesLeft: 2, problem: null, price: { total: "free" } },
    ] }, "2035-06-01")).toThrow();
  });
  it("projects only known pizza menu IDs and prices", () => {
    expect(projectPizza({ menu: [
      { id: "margherita", name: "Margherita", price: "$12.00", ingredients: "Tomato", dietary: "Vegetarian", allergens: "Wheat, milk" },
      { id: "vegan", name: "Roasted Veg", price: "$13.00", ingredients: "Vegetables", dietary: "Vegan", allergens: "Wheat" },
    ], cart: { items: [{ id: "margherita", quantity: 2 }] } })).toEqual({ menu: [
      { id: "margherita", priceCents: 1200 }, { id: "vegan", priceCents: 1300 },
    ] });
    expect(() => projectPizza({ menu: [{ id: "secret", name: "Secret", price: "$12.00", ingredients: "x", dietary: "x", allergens: "x" }] })).toThrow();
  });
});
