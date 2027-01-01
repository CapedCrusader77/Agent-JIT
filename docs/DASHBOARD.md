# Dashboard guide

Start the demo as described in the [README](../README.md). Open the dashboard at the configured guesthouse origin. The application embeds the guesthouse, Harbor Tours and Little Oven Pizza in separate frames and checks message origins and sources.

## Inspect executions

Use **Execution source** to switch between the bundled Chrome reference snapshot, runs from this tab or both. The workflow count includes the built-in workflow and saved programs. The remaining metrics and charts reflect the selected runs. Session history holds up to 500 runs and clears on reload.

Select a bar or a point in **Execution latency** to inspect that run. The dashed line marks the 95th percentile. **Run outcomes** counts completed runs, runs stopped by a guard and other outcomes. An expected guard can be a correct benchmark result even though the workflow did not complete.

Choose **View all** to search by workflow, execution ID, status, guard code or source. **Export results** downloads all matching records across pages. Open a row to inspect its inputs, output when available and raw report, or export just that execution. Review exported data before sharing it.

On small screens, the navigation uses shorter labels to keep all six sections visible. The theme switch follows your system preference until you choose a theme. The browser remembers this choice when local storage is available.

## Inspect and compare traces

Open **Trace inspector** and search for a trace or span ID, tool name, origin, date or recorded value. Try `quote_stay` to see only quote calls. Search ignores case. Combine terms to match trace metadata and a single span. **Filters** narrows turns by status, origin, source, tool and consent. Sort the matches by recording order, start time, duration or model calls.

Choose a turn, then select a span in **Execution timeline**. Type and status filters affect the timeline only. **Show full trace** restores context without clearing your search. Follow parent or child links to explore nesting. Times are offsets from the start of the turn and nested spans can overlap. **Raw JSON** shows the selected span as recorded. Expand **Consent decisions** to check when and where a site requested permission.

With two or more matching turns, choose **Compare traces**. The selected turn starts as Trace A. Choose Trace B or swap the pair. Numeric changes are B minus A. The inspector pairs calls by origin, operation and occurrence in recording order. Inserting another call to the same operation can shift subsequent matches. Expand a pair to review timing, argument and response changes. Consent events are compared in recorded order.

The inspector only searches validated trace fields and source labels. Model prompts and reply text are excluded. Token totals require reported totals for every model call. Imported data has unverified provenance. **Export** includes the complete trace, or both complete traces and their differences in the comparison dialog, even when spans are filtered. Review the contents before sharing.

## Presets, reruns and comparisons

1. In **Workflow runner**, select a saved workflow or the built-in guesthouse workflow. Fill the inputs, choose **Save preset**, give it a name and choose **Save inputs**. For v2 JSON edits, choose **Apply input fields** before saving or approving reads. Presets are available for workflows with parameters. Save a draft in Compiler studio first.
2. Select a preset to refill the form. This clears read approvals, booking form review and model advice options. The browser stores up to 20 named input sets per workflow in IndexedDB. Avoid private values. Use the × next to a preset to remove it. Removing the workflow also deletes its presets. Presets stay local and are excluded from workflow exports.
3. Open an execution from history, a chart or the runner and choose **Review rerun**. Review the loaded inputs, including any dates, and grant the required permissions again. Select **Run workflow** to make fresh reads. The original execution remains unchanged. Reruns use the workflow ID. A deleted workflow or superseded draft cannot be replaced by another workflow with the same name.
4. On **Dashboard**, select **Compare runs** to inspect two executions from the selected source. Use **View all** first to narrow the options by search or outcome. The comparison includes matches across pages. Choose two different runs or swap them to reverse the difference. **Export** includes both reports and field changes. **Benchmark lab** also offers **Compare runs** under **Measured executions**.

The comparison shows status, guard, latency and model calls. A benchmark check appears when available. Numeric differences are B minus A. Each pair represents two observations, which may use different workflows, data or environments. A missing output is distinct from a matching output. Outputs and inputs are compared by field and array position. Review exports before sharing them.

## Compile and run

Choose a site in **Compiler studio** for a walkthrough. Each set uses the same v2 compiler. The play button on a site card compiles that set without running a site tool.

| Guide | Evidence | Default split | Inferred task |
| --- | --- | --- | --- |
| Tidewhistle Guesthouse | Scripted Chrome recordings of native search and quote calls | 3 training, 1 holdout | Choose the cheapest available room and obtain its quote |
| Harbor Tours | Projected departure reads from the local demo, labeled by lowest total price | 4 training, 2 holdouts | Return the cheapest fitting tour ID |
| Little Oven Pizza | Synthetic menu snapshots with changing prices | 4 training, 2 holdouts | Select the cheapest menu item ID without changing the cart |

1. Expand **Inspect tool calls** on an example to review the arguments and results. Change its role to Training, Holdout or Skip. Use two or more distinct training examples and at least one separate holdout.
2. Select **Compile workflow**. **Holdout results** shows which tool calls and outputs matched. The compiler checks recorded results without contacting the sites or a model. These checks do not measure live model performance.
3. To try a failure, change the goal of Harbor Tours example 5 to `"wrong"` and compile. Compare the observed and predicted IDs. **Review example 5** focuses the field. Restore the original goal or select **Reset set** to discard edits to this set. Other guides keep their edits until reload.
4. Inspect the inferred parameters, selection rules, dependency graph or JSON IR. Open the draft in **Workflow runner** or save it to **Workflow library**. The guided Guesthouse and Tours workflows suggest a future date for fresh reads. Verify it and approve the listed permissions before running. A Tours selection does not establish age eligibility.

**My traces** appears after recording or importing a turn. Use **Tours console** to record native Tours turns. Enable recording before sending a request. Supply original structured inputs and the observed goal for each example, including quotation marks around a string tour ID. Skip unrelated records. Keep consent events intact.

To refresh the bundled Tours evidence, run `node scripts/capture-tours.mjs` in a second terminal while the default local demo is running. This uses an isolated Chrome context with GET requests restricted to the local Tours origin. It validates six projected reads and their price-based labels before replacing `dashboard/data/tours.json`. Dates and inventory can change. Rebuild the dashboard to use the new file.

For additional guesthouse turns, use **Agent console** and enable recording before sending a request. The native site may require provider configuration and may charge for live requests. Use synthetic task data. The recorder projects reviewed fields and discards incomplete turns. Imported traces and workflows are untrusted and cannot establish provenance.

The v1 library entries remain executable through the v1 runner. Storage is versioned. Recompile from reviewed evidence to create a v2 workflow from a v1 procedure. No automatic conversion infers missing semantics.

## Find and compare workflows

Open **Workflow library** to search by name, ID, site, origin, tool, operation or input path. Terms match together and ignore case. Try `guesthouse quote_stay`. **Filters** narrows the list by site, bundled or saved source, IR format and whether the workflow takes inputs. Use **Clear filters** to reset the list.

Select a star to favorite a workflow. Choose **Favorites** to show only starred entries, or sort by **Favorites first** to keep the rest visible. Favorites are stored in IndexedDB for this browser and origin. They follow the workflow ID, even when two saves have the same name. Removing a saved workflow also removes its star and input presets.

Choose **Compare** on an entry to put it in **Version B**, or use **Compare versions** to start with the first result. Both selectors include the full library. Each save is a separate snapshot with a unique ID. IR v1 and v2 identify formats. The library does not infer revision history from names.

Review the site, ordered tool calls, inputs, selection and result together. Field changes compare JSON paths from A to B, including step indexes. **Swap versions** reverses the direction. Moving a step can change several paths. **Export** includes both definitions and all changes, even when filtering the view. Sample inputs, favorites, permissions and presets are excluded. Check constants in the IR before sharing. Comparing workflows never executes them.

## Measurements

**Benchmark lab** displays the [versioned matched comparison](../benchmarks/results/comparison-120-2026-12-30.json) and offers raw JSON export. The fixture comparison is deterministic and synthetic. Correctness includes successful tasks, expected safe runtime rejections and expected compilation rejections. Completion counts successful tasks only. Not-applicable scenarios are excluded. See the [validation report](FINAL_VALIDATION.md) for denominators.

Open **Inspect failed fixture checks** below the table to see the mode, case ID, category, expected outcome and recorded result of a failed synthetic check. These failures belong to the versioned report. They do not affect the session benchmark.

### Compare benchmark sessions

1. Choose 6, 12 or 36 cases and select **Run benchmark**. Each case runs the compiled guesthouse workflow against the site. The reservation book independently supplies the expected lowest room and total, or the expected guard, after timing. An expected block passes the check and counts as guarded. Completion counts only completed runs.
2. Run a second batch or compare with the pinned Chrome reference. The session selector retains the latest 20 local batches, rechecks and single agent comparisons in memory until reload. **Export results** saves the selected rows as JSON.
3. Select **Compare sessions**, choose two distinct batches and use **Swap sessions** to reverse B minus A. The table shows the full sessions by default. **Matched only** limits both columns to the same workflow, arrival, night count and party size. Duplicate stays pair once in occurrence order. Dates are relative to the day of execution, so the reference may have no matches.
4. Expand a matched stay for the two results. A pass turning into a failure with the same expectation is a regression. The reverse is a recovery. Changes to the expected room, price or guard appear separately. **Export** saves both source sessions, all and matched summaries, and the zero-based row indexes and latency difference for every pair.

Rates use returned reports only. Check pass rate excludes unchecked reports. Total runtime sums individual execution durations, excluding inventory checks and time between executions. The p95 uses the nearest rank. Browser timing varies with machine and site state. Neither scripted model replies nor synthetic comparisons establish live model accuracy or cost savings.

### Diagnose a failed check

Select a segment above the charts or filter **Measured executions** by failed checks, passes or guards. The **Failed checks** panel shows the expected and observed results, runtime message, last recorded workflow step when available, and a suggested investigation. Open **Inspect execution** for the full report or a permission-reviewed rerun. **Recheck failed** runs fresh read-only checks for those inputs in a separate session. The original verdict stays attached to its original report.

Stopping or leaving the lab interrupts the active batch. Only reports actually returned by the runtime are counted. An interrupted measurement identifies the missing case and preserves earlier results. Sessions with no reports cannot be compared.

## Reproduce

Stop the demo before running browser and conformance checks. Run the commands sequentially.

```sh
npm run check
npm test
npm run build
npm run evaluate
npm run evaluate:compare
npm run evaluate:live
npm run test:browser
npm run conformance
```

The live command is a dry run by default. See [live evaluation](LIVE_EVALUATION.md) for budget and credential requirements. Browser test artifacts are written under the ignored `test-results` directory.
