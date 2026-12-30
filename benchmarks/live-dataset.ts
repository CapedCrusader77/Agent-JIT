import { stayEvidence } from "./schema-fixtures";
import { pizzaExamples } from "../examples/pizza-training";
import type { Evidence, Program } from "../packages/schema-compiler";

export const datasetVersion = "live-matched/v1";
export const categories = ["normal", "changed_inventory", "changed_prices", "different_input", "empty", "ambiguous", "invalid", "tool_failure", "permission_denial", "unsupported"] as const;
export type Category = typeof categories[number];
export type Family = "guesthouse" | "tours" | "pizza";
export type TaskFamily = Exclude<Family, "pizza">;
export type Task = { id: string; family: TaskFamily; category: Category; input: Record<string, string | number> };
function day(offset: number) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}
export const tasks: Task[] = categories.flatMap((category, i) =>
  (["guesthouse", "tours"] as const).map((family): Task => ({
    id: family + "-" + category, family, category,
    input: family === "guesthouse"
      ? { arrival: day(20 + i), nights: category === "invalid" ? 0 : 2 + i % 4, party: 1 + i % 3 }
      : { day: day(20 + i), people: category === "invalid" ? -1 : 1 + i % 3 },
  })));
function tourTraining(i: number): Evidence {
  const date = day(2 + i);
  const departures = [
    { tourId: "a", time: "09:00", placesLeft: 4, priceCents: 3000 + i * 10 },
    { tourId: "b", time: "11:00", placesLeft: 9, priceCents: 5000 - i * 40 },
    { tourId: "c", time: "15:00", placesLeft: 2, priceCents: 2000 + i * 500 },
  ];
  return { id: "training-tour-" + i, input: { day: date, people: i + 1 }, status: "ok", consent: [],
    calls: [{ tool: "website_find_departures", args: { date, adults: i + 1, children: 0, under4s: 0 }, result: { departures } }],
    output: [...departures].sort((a, b) => a.priceCents - b.priceCents)[0]!.tourId };
}
export function training(family: Family) {
  if (family === "pizza") return pizzaExamples();
  return family === "guesthouse" ? Array.from({ length: 7 }, (_, i) => {
    const e = stayEvidence(i);
    const input = e.input as { arrival: string; nights: number; party: number };
    const old = Date.parse(input.arrival);
    const arrival = day(3 + i);
    const shift = (value: string) => new Date(Date.parse(value) - old + Date.parse(arrival)).toISOString().slice(0,10);
    for (const call of e.calls) {
      const args = call.args as { checkIn: string; checkOut: string };
      args.checkIn = shift(args.checkIn); args.checkOut = shift(args.checkOut);
    }
    input.arrival = arrival;
    return e;
  })
    : Array.from({ length: 5 }, (_, i) => tourTraining(i));
}
export type ReplayTemplate = { program: Program; example: Evidence };
