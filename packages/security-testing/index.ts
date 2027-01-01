export type PropertyResult<T> = { ok: true; seed: number; cases: number } |
  { ok: false; seed: number; index: number; input: T; error: string };

// A deterministic stream suitable for test data. It is not a source of
// cryptographic randomness.
export function seededRandom(seed: number) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error("Invalid seed");
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

// The generator and assertion are supplied by the test author. The seed and
// index reproduce the generated input by replaying the same generator.
export async function checkProperty<T>(options: {
  seed: number; cases: number; generate: (random: () => number, index: number) => T;
  property: (input: T, index: number) => void | Promise<void>;
}): Promise<PropertyResult<T>> {
  if (!Number.isInteger(options.cases) || options.cases < 1 || options.cases > 100000)
    throw new Error("Invalid case count");
  const random = seededRandom(options.seed);
  for (let index = 0; index < options.cases; index++) {
    const input = options.generate(random, index);
    try { await options.property(input, index); }
    catch (error) {
      return { ok: false, seed: options.seed, index, input, error: error instanceof Error ? error.message : String(error) };
    }
  }
  return { ok: true, seed: options.seed, cases: options.cases };
}
