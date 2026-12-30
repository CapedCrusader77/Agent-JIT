import { addDays } from "../packages/workflow-ir";
export function cases(today: string, count: number) {
  return Array.from({ length: count }, (_, i) => {
    // Known occupied suite windows exercise real empty-inventory guards.
    const occupied = i % 9 === 6;
    return {
      arrival: addDays(today, occupied ? (i % 2 ? 15 : 48) : 90 + i * 3),
      nights: 2 + ((i * 7) % 6),
      party: occupied ? 4 : 1 + ((i * 3) % 4),
    };
  });
}
