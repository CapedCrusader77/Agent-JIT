# Deterministic evaluation artifacts

Run `npm run evaluate:compare` for the matched three-mode comparison. The versioned raw result and interpretation are described in [Final validation](../docs/FINAL_VALIDATION.md). Run `npm run evaluate:live` for a provider dry run. See [Live evaluation](../docs/LIVE_EVALUATION.md) before authorizing requests.

`datasets/scenarios.json` contains 120 versioned synthetic scenarios: ten each for fresh data, changed inventory, changed prices, reordered responses, empty inventory, tied minima, tool failures, missing input, incompatible schemas, adversarial extra fields, ambiguous compiler inference, and consent applicability.

Run the fixture evaluation from the repository root:

```sh
npm run evaluate
```

The command compiles and validates the supported workflow, evaluates each applicable scenario using deterministic tool receipts, compares one literal stored receipt replay, and writes raw rows plus summary to `benchmarks/results/latest.json`. That moving output is ignored because timing fields vary by machine. `results/fixture-120-2026-12-30.json` preserves the raw result from the documented run. Pass alternate paths as arguments to `scripts/evaluate.mjs` when required.

The standard LLM baseline is intentionally marked `NOT_RUN`; no live provider is called. Consent-denial cases are marked not applicable because the compiled workflow only performs read-only calls. This dataset checks the existing guesthouse contract and its guard behavior; it is not a general task benchmark or evidence of production speedup.
