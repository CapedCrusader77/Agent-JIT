# Benchmarks

## Existing harness

The Benchmark Lab runs the bundled lowest-price workflow against fresh Tidewhistle inventory for date-relative cases defined in `dashboard/scenarios.ts`. It checks the selected room and price, or expected empty/tie guards, against the site's reservation book. It measures interpreter elapsed time and model events. The optional comparison requires a compatible non-mock recorded turn and checks each side against its own inventory.

This harness is useful for local regression checks. It is not an equivalent three-mode comparison: its agent-side comparator is a recorded turn rather than a controlled baseline rerun on the same fixture. It does not establish live cost savings or a statistically supported break-even. The browser integration tests provide scripted model responses, and fixture counters must not be reported as real provider usage.

## Deterministic scenario runner

Run `npm run evaluate` for the checked-in 120-case dataset at `benchmarks/datasets/scenarios.json`. The cases cover fresh data, changed inventory, changed prices, reordered responses, empty results, tied minima, tool failures, missing inputs, incompatible schemas, adversarial extra fields, ambiguous inference, and read-only consent applicability. The command writes raw per-case output to the moving artifact `benchmarks/results/latest.json`; the documented run is also preserved as `benchmarks/results/fixture-120-2026-12-30.json`.

The 2026-12-30 run reported 110/110 applicable AgentJIT checks correct, with 10 consent cases marked not applicable to the read-only IR. Literal trace replay passed 1/100 applicable cases, where the task input and data matched its recorded receipt. The standard LLM baseline was not run. These are synthetic fixtures; timings are local process measurements, not production performance claims or evidence for a break-even calculation.

## Reproduction

Start the local demo with `npm run demo`, open the dashboard, choose **Benchmark lab**, select a case count, and run it. Export the JSON from the lab for per-case results. The project's automated checks are:

```sh
npm run evaluate
npm test
npm run test:browser
```

The regular demo defaults to ports 8080, 8081 and 8083. Playwright uses guesthouse port 18080, Harbor Tours port 8081 and Pizza port 8083 by default, and the conformance script uses the same local origins. See [EVALUATION.md](EVALUATION.md) for environment and evidence limits.

## Results

The deterministic fixture output is current for the command above. The repository also contains bundled reference snapshots and fixture-backed examples; earlier project notes include historical latency and correctness values that have not been independently reproduced here. Local scripted conformance passed with an HTTP warning and Harbor Tours review warnings. Raw live-provider results, uncertainty estimates, and break-even measurements are unavailable.
