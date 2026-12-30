import type { Evidence } from "../packages/schema-compiler";

// Synthetic, independent menu snapshots used only to infer and hold out a
// reviewed read workflow. The final program is produced by compileProgram.
export function pizzaTraining(i: number): Evidence {
  const menu = [
    { id: "margherita", priceCents: 1200 + i * 80 },
    { id: "pepperoni", priceCents: 1400 - i * 35 },
    { id: "garden", priceCents: 1350 + (i % 2) * 30 },
    { id: "vegan", priceCents: 1300 + i * 20 },
  ];
  const cheapest = [...menu].sort((a, b) => a.priceCents - b.priceCents)[0]!;
  return { id: "training-pizza-" + i, input: {}, status: "ok", consent: [],
    calls: [{ tool: "website_get_restaurant_state", args: {}, result: { menu } }], output: cheapest.id };
}

export function pizzaExamples() {
  return Array.from({ length: 6 }, (_, i) => pizzaTraining(i));
}
