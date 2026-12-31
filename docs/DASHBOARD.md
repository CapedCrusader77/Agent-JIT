# Dashboard guide

Start the demo as described in the [README](../README.md). Open the dashboard at the configured guesthouse origin. The application embeds the guesthouse, Harbor Tours and Little Oven Pizza in separate frames and checks message origins and sources.

## Inspect executions

Use **Execution source** to switch between the bundled Chrome reference snapshot, runs from this tab or both. The workflow count includes the built-in workflow and saved programs. The remaining metrics and charts reflect the selected runs. Session history holds up to 500 runs and clears on reload.

Select a bar or a point in **Execution latency** to inspect that run. The dashed line marks the 95th percentile. **Run outcomes** counts completed runs, runs stopped by a guard and other outcomes. An expected guard can be a correct benchmark result even though the workflow did not complete.

Choose **View all** to search by workflow, execution ID, status, guard code or source. **Export results** downloads all matching records across pages. Open a row to inspect its inputs, output when available and raw report, or export just that execution. Review exported data before sharing it.

On small screens, the navigation uses shorter labels to keep all six sections visible. The theme switch follows your system preference until you choose a theme. The browser remembers this choice when local storage is available.

## Presets, reruns and comparisons

1. In **Workflow runner**, select a saved workflow or the built-in guesthouse workflow. Fill the inputs, choose **Save preset**, give it a name and choose **Save inputs**. For v2 JSON edits, choose **Apply input fields** before saving or approving reads. Presets are available for workflows with parameters. Save a draft in Compiler studio first.
2. Select a preset to refill the form. This clears read approvals, booking form review and model advice options. The browser stores up to 20 named input sets per workflow in IndexedDB. Avoid private values. Use the × next to a preset to remove it. Removing the workflow also deletes its presets. Presets stay local and are excluded from workflow exports.
3. Open an execution from history, a chart or the runner and choose **Review rerun**. Review the loaded inputs, including any dates, and grant the required permissions again. Select **Run workflow** to make fresh reads. The original execution remains unchanged. Reruns use the workflow ID. A deleted workflow or superseded draft cannot be replaced by another workflow with the same name.
4. On **Dashboard**, select **Compare runs** to inspect two executions from the selected source. Use **View all** first to narrow the options by search or outcome. The comparison includes matches across pages. Choose two different runs or swap them to reverse the difference. **Export** includes both reports and field changes. **Benchmark lab** also offers **Compare runs** under **Measured executions**.

The comparison shows status, guard, latency and model calls. A benchmark check appears when available. Numeric differences are B minus A. Each pair represents two observations, which may use different workflows, data or environments. A missing output is distinct from a matching output. Outputs and inputs are compared by field and array position. Review exports before sharing them.

## Compile and run

1. Open **Compiler studio**. The bundled guesthouse examples are scripted browser test recordings. Choose training and holdout roles and select **Compile workflow**.
2. Inspect the inferred instructions, selection rules, dependency graph and any rejection message. Compilation needs at least two distinct training examples and a separate holdout.
3. Open the draft in **Workflow runner** or save it to **Workflow library**. Review each requested permission before running. The runner retrieves fresh site data.
4. Use **Tours console** to record native Harbor Tours turns. Enable recording before sending a request. In the studio supply the original structured inputs and the observed structured tour selection for each example. Select training and holdout roles for the Tours records and skip unrelated records. A successful Tours selection does not establish age eligibility.

For additional guesthouse turns, use **Agent console** and enable recording before sending a request. The native site may require provider configuration and may charge for live requests. Use synthetic task data. The recorder projects reviewed fields and discards incomplete turns. Imported traces and workflows are untrusted and cannot establish provenance.

The v1 library entries remain executable through the v1 runner. Storage is versioned. Recompile from reviewed evidence to create a v2 workflow from a v1 procedure. No automatic conversion infers missing semantics.

## Measurements

**Benchmark lab** displays the [versioned matched comparison](../benchmarks/results/comparison-120-2026-12-30.json) and offers raw JSON export. The fixture comparison is deterministic and synthetic. Correctness includes successful tasks, expected safe runtime rejections and expected compilation rejections. Completion counts successful tasks only. Not-applicable scenarios are excluded. See the [validation report](FINAL_VALIDATION.md) for denominators.

The session benchmark runs date-relative guesthouse cases against the local site. It measures execution and independently checks the selected room or expected guard. Browser timing depends on the machine. Session records and the bundled reference snapshot remain separate. Neither scripted model replies nor synthetic comparisons establish live model accuracy or cost savings.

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
