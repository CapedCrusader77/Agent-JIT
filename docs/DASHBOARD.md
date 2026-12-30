# AgentJIT dashboard

Follow the [local setup](../README.md#run-locally), run `npm run demo` and open [the dashboard](http://127.0.0.1:8080/dashboard/). Use the exact origin. The React application loads the official guesthouse in a same-origin frame. The site's mounted engine owns action dispatch, model settings and native review dialogs. The React application receives opted-in traces only from that frame and origin.

## From a trace to a run

1. Open **Trace inspector**. Select a turn and click spans to inspect their timing, parent IDs, tool arguments, structured results and model counters. Expand consent decisions to review the recorded events. The recorder limits payloads to its [approved schema](../packages/trace-recorder/schema.ts). It doesn't store full prompts or unrestricted website responses.
2. Open **Compiler studio**. The four bundled turns came from the Chrome compiler test. The model replies and usage counters were scripted. The site produced the actual room results. Inspect the task inputs, keep three training examples and one holdout, then compile. Try removing the holdout to see a rejection. Select graph nodes to see dependencies, or inspect the restricted JSON IR.
3. Run the draft directly or save it. **Workflow library** validates JSON imports, stores saved programs in IndexedDB and offers search, inspection, export and removal. Treat imported traces and programs as untrusted. Validation checks structure and allowed instructions. It cannot verify who created a file.
4. **Workflow runner** generates fields from the program's argument bindings. Enter a future stay of 1–14 nights for 1–4 guests. Run the workflow, inspect the step log and export the report. Only a room search or a search followed by a no-extras quote is supported. The interpreter reads current inventory each time.
5. Review and advisory fallback are opt-in. A fresh quote can request the site's own confirmation to fill a draft. Confirming clears extras and never places a reservation. Eligible failures can offer one separately approved model response with no tool access. Review [runtime limits](RUNTIME.md) before enabling either option.

To record your own turns, open **Agent console**, configure the guesthouse provider if necessary, then enable **Record AgentJIT traces** before sending a request. A provider may charge for live turns. Use synthetic stay details. For compilation, enter the original typed task input for each turn, assign training and holdout roles, and skip unrelated turns. Keep the same input structure across examples. Downloaded files can include dates, guest counts and runtime output. Only saved workflows persist in the dashboard after a reload. The guesthouse has its own storage and history.

## Understanding measurements

**Dashboard** counts bundled and saved programs. The execution selector filters the timing chart, outcomes, activity table and execution counters. The default combines the reference snapshot and up to 500 runner and benchmark executions in this tab. Choose **This session** to exclude the snapshot. Captured agent turns are separate from workflow executions. Median latency averages the middle pair for even samples. The p95 is the nearest rank. Completion counts only completed runs, so an expected guard can lower completion while passing a correctness check.

**Benchmark lab** runs the bundled lowest-price program on 6, 12 or 36 date-relative [cases](../dashboard/scenarios.ts). It measures the interpreter's elapsed time and model events. After timing, it independently ranks rooms from the site's reservation book and checks the selected room and price, or the precise empty/tie guard. Both paths use the same underlying site data. Timings depend on the browser and machine. The exported JSON includes per-case inputs, expectations, reports and pass flags.

The optional comparison needs a successful recorded turn with non-mock model spans, a search and a quote for the same stay, and no consent events. Request the cheapest room without extras. The lab reruns that stay through the interpreter. The recorded end-to-end turn and new workflow may see different inventory. Each is checked against its own inventory. Imported trace data is self-reported. One pair cannot establish a speedup across tasks.

## Reproduce

With the demo stopped, run these commands sequentially.

```sh
npm run check
npm test
npm run test:browser -- --workers=1
npm run conformance
npm run build
```

The browser suite writes screenshots and compiler evidence under `test-results/`. The dashboard uses the training and held-out arrays from that compiler evidence in [recordings.json](../dashboard/data/recordings.json). To refresh the [reference snapshot](../dashboard/data/snapshot.json), run `npm run snapshot` after building, then rebuild. It starts the local sites, warms up once in Chrome with UTC dates, blocks external requests and writes 36 timed reports only if every check passes with zero model calls. The dashboard uses no live model by default.
