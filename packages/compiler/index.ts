import { guesthouse, traceSchema, type Trace, type Quote } from "../trace-recorder/schema";
import { flattenInput, workflowSchema, type Workflow } from "../workflow-ir";
import { inventory, runWorkflow } from "../runtime";
import { dataflow, inferBindings, inferSelection, type Row } from "./dataflow";

export type Example = { input: unknown; trace: Trace };
type Evidence = Row & { input: unknown; quote?: Quote };

function evidence({ input, trace: raw }: Example): Evidence {
  const trace = traceSchema.parse(raw);
  const [agent, ...events] = trace.spans;
  if (trace.status !== "ok" || trace.consent.length || agent?.kind !== "agent" ||
      trace.spans.some(s => s.status !== "ok" || s.origin !== guesthouse) ||
      events.some(s => s.parent !== agent.id))
    throw new Error("Expected one successful local read-only turn without consent events");

  // Require a distinct model step between the two reads. Parallel siblings
  // cannot have consumed one another's results even when arguments coincide.
  const kinds = events.map(s => s.kind).join(",");
  const single = "model_call,tool,model_call";
  if (kinds !== single && kinds !== single + ",tool,model_call")
    throw new Error("Unsupported tool sequence or missing model step");
  const first = events[1], next = events[3];
  if (first?.kind !== "tool" || !first.search || first.outcome !== "returned")
    throw new Error("Expected a successful room search");
  const search = first.search;
  const rooms = inventory(search);
  const leaves = flattenInput(input);
  if (!next) return { input, leaves, search, rooms };
  if (next.kind !== "tool" || !next.quote || next.outcome !== "returned" ||
      next.startMs < first.startMs + first.durationMs || events[2]!.startMs < first.startMs ||
      events[2]!.startMs > next.startMs)
    throw new Error("Expected a subsequent successful quote");
  const quote = next.quote;
  return { input, leaves, search, rooms, quote, selected: quote.args.roomId };
}

function lower(rows: Evidence[]): Workflow {
  const first = rows[0]!;
  const shape = (row: Row) => JSON.stringify(row.leaves.map(l => [l.path, typeof l.value]));
  if (rows.some(row => shape(row) !== shape(first) || !!row.quote !== !!first.quote))
    throw new Error("Inconsistent training shape");
  const steps: unknown[] = [{
    id: "search", op: "TOOL_CALL", tool: "website_search_rooms",
    action: first.search.action, toolSchemaVersion: first.search.toolSchemaVersion,
    args: inferBindings(rows),
  }];
  if (first.quote) {
    steps.push(
      { id: "choice", ...inferSelection(rows), from: "search", field: "freeRooms", ties: "reject" },
      { id: "room", op: "GET_FIELD", from: "choice", field: "roomId" },
      {
        id: "quote", op: "TOOL_CALL", tool: "website_quote_stay",
        action: first.quote.action, toolSchemaVersion: first.quote.toolSchemaVersion,
        args: { stayFrom: "search.args", roomIdFrom: "room" },
      },
    );
  }
  steps.push({ op: "RETURN", from: first.quote ? "quote" : "search" });
  return workflowSchema.parse({ version: 1, origin: guesthouse, steps });
}

// Feed an observed receipt into the interpreter only AFTER it predicted
// the call. The reader is private to validation and never shipped in the IR.
async function verify(workflow: Workflow, row: Evidence) {
  const expected = row.quote ? [row.search, row.quote] : [row.search];
  let cursor = 0;
  const output = await runWorkflow(workflow, row.input, async (name, args) => {
    const call = expected[cursor++];
    const tool = call && "roomId" in call.args ? "website_quote_stay" : "website_search_rooms";
    if (!call || name !== tool || JSON.stringify(args) !== JSON.stringify(call.args))
      throw new Error("Predicted tool or arguments differ at call " + cursor);
    return call;
  });
  if (cursor !== expected.length || output.action !== expected.at(-1)!.action)
    throw new Error("Incomplete execution");
  return cursor;
}

export async function compileWorkflow(training: Example[], heldOut: Example[]) {
  if (!Array.isArray(training) || !Array.isArray(heldOut) || training.length < 2 || heldOut.length < 1 ||
      training.length + heldOut.length > 128)
    throw new Error("Require at least two training examples and one holdout, at most 128 total");
  const ids = new Set<string>(), tasks = new Set<string>(), queries = new Set<string>();
  function collect(example: Example) {
    const row = evidence(example);
    const id = example.trace.executionId;
    const task = JSON.stringify(row.leaves);
    const query = JSON.stringify(row.search.args);
    if (ids.has(id) || tasks.has(task) || queries.has(query))
      throw new Error("Duplicate execution, input or query across examples");
    ids.add(id);
    tasks.add(task);
    queries.add(query);
    return row;
  }
  const rows = training.map(collect);
  const workflow = lower(rows);
  for (const row of rows) await verify(workflow, row);

  // No candidate generation, tie breaking or repair using the test set.
  let verifiedCalls = 0;
  for (const [i, example] of heldOut.entries()) {
    try {
      verifiedCalls += await verify(workflow, collect(example));
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Invalid evidence";
      throw new Error("Held-out example " + (i + 1) + " failed: " + reason);
    }
  }
  return {
    workflow, graph: dataflow(workflow),
    validation: { trainingCount: rows.length, heldOutCount: heldOut.length, heldOutToolCalls: verifiedCalls },
  };
}
