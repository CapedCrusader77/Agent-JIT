import { example } from "./evaluate";
import { projectGuesthouse } from "../packages/schema-compiler/catalog";
import type { Evidence } from "../packages/schema-compiler";
export function stayEvidence(i: number, ambiguous = false, choice?: number): Evidence {
  const e = example(i, "fresh_data", choice, ambiguous);
  const search = e.trace.spans.find(s => s.kind === "tool" && s.search);
  const quote = e.trace.spans.find(s => s.kind === "tool" && s.quote);
  if (search?.kind !== "tool" || !search.search || quote?.kind !== "tool" || !quote.quote) throw new Error("Missing fixture");
  return { id: e.trace.executionId, input: e.input, status: "ok", consent: [],
    calls: [
      { tool: search.name, args: search.search.args, result: projectGuesthouse(search.search) },
      { tool: quote.name, args: quote.quote.args, result: projectGuesthouse(quote.quote) },
    ], output: projectGuesthouse(quote.quote) };
}
