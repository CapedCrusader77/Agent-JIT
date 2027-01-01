import { z } from "zod";
import { type Catalog, type Program, type Permission } from "../schema-compiler";
import { describeCatalog, runReviewedProgram, sealProgram, type ProgramSeal, type Reviewed } from "../governance";

export function defineRead<A extends z.ZodType, R extends z.ZodType>(definition: {
  origin: string; version: string; args: A; result: R;
  execute: (args: z.output<A>) => Promise<z.input<R>>;
}) {
  return definition;
}
type Tool = {
  origin: string; version: string; args: z.ZodType; result: z.ZodType;
  execute: (args: never) => Promise<unknown>;
};
type Tools = Record<string, Tool>;
type Binding = Extract<Program["steps"][number], { op: "call" }>["args"][string];

// A typed call builder checks tool names and argument keys at authoring time.
// The interpreter validates bindings and resolved values at runtime.
export function createDeveloperSdk<T extends Tools>(tools: T, reviewed: Reviewed, permit: Permission) {
  const bindings = Object.fromEntries(Object.entries(tools).map(([name, tool]) => [name, Object.freeze({ ...tool })]));
  const catalog: Catalog = Object.fromEntries(Object.entries(tools).map(([name, t]) => [name, {
    origin: t.origin, effect: "read", args: t.args, result: t.result,
  }]));
  const live = (name: string) => {
    const current = tools[name];
    return current ? describeCatalog({ [name]: { origin: current.origin, effect: "read", args: current.args, result: current.result } },
      { [name]: current.version })[name] : undefined;
  };
  function call<K extends keyof T & string>(tool: K,
    args: { [P in keyof z.input<T[K]["args"]>]: Binding }): Extract<Program["steps"][number], { op: "call" }> {
    return { op: "call", tool, args: args as Record<string, Binding> };
  }
  async function run(program: Program, input: unknown, seal: ProgramSeal) {
    return runReviewedProgram(program, input, catalog, reviewed, live, permit, async (name, args) => {
      const tool = tools[name];
      const bound = bindings[name];
      if (!tool || !bound || tool.execute !== bound.execute || tool.args !== bound.args ||
          tool.result !== bound.result || tool.origin !== bound.origin || tool.version !== bound.version)
        throw new Error("Tool changed before invocation");
      // runProgram has already parsed arguments and will parse the result.
      // Parsing twice would apply non-idempotent transforms twice.
      return bound.execute(args as never);
    }, seal);
  }
  return { call, run, seal: (program: Program) => sealProgram(program, reviewed) };
}
