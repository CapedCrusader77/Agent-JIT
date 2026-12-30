import { projectGuesthouse } from "../packages/schema-compiler/catalog";
import type { Evidence } from "../packages/schema-compiler";
import type { Recording } from "./model";

// Only reviewed native receipt projections are accepted. Model text is never
// interpreted as a structured goal. Tours goals must be supplied explicitly.
export function normalizeRecording(record: Recording, input: unknown, output?: unknown): Evidence {
  const { trace } = record;
  if (trace.status !== "ok" || trace.consent.length) throw new Error("Failed turns or consent decisions cannot be compiled.");
  const calls: Evidence["calls"] = [];
  let last: unknown;
  for (const span of trace.spans) {
    if (span.kind !== "tool") continue;
    if (span.status !== "ok" || span.outcome !== "returned") throw new Error("A tool did not return successfully.");
    if (span.search || span.quote) {
      const receipt = (span.search ?? span.quote)!;
      if (span.origin !== trace.origin) throw new Error("Unexpected tool origin.");
      last = projectGuesthouse(receipt);
      calls.push({ tool: span.name, args: receipt.args, result: last });
    } else if (span.departures) {
      if (span.origin !== trace.origin) throw new Error("Unexpected tool origin.");
      last = span.departures.result;
      calls.push({ tool: span.name, args: span.departures.args, result: last });
    } else throw new Error("Unsupported native tool receipt: " + span.name);
  }
  if (!calls.length) throw new Error("No reviewed native tool receipts.");
  if (calls.some(c => c.tool === "website_find_departures") && output === undefined)
    throw new Error("Provide the observed structured Tours goal (for example a tourId).");
  return { id: trace.executionId, input, calls, output: output === undefined ? last : output,
    consent: trace.consent, status: trace.status };
}
