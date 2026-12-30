# Evaluation protocol and current evidence

For the current matched literal, parameterized and inferred comparison, see [Final validation](FINAL_VALIDATION.md). The older v1 protocol below remains available as a regression reference. Optional live evaluation is documented in [Live evaluation](LIVE_EVALUATION.md).

## Reproduction commands

Use Node.js 22.13+ and npm. The project imports a pinned Agentic Web starter revision (`7d00d2bb923befe3646601a513a8fcd0c816bb74`). Then run:

```sh
npm ci
npm run check
npm test
npm run build
npm run evaluate
npx playwright install chrome
npm run test:browser
npm run conformance
```

The browser tests exercise actual website code and dialogs with scripted model responses. They are deterministic integration tests, not a live provider experiment. The conformance script uses local sites and the official checker's scripted-only mode.

`npm run evaluate` runs the checked-in 120-case fixture dataset, compiles and validates the supported workflow, tests an exact literal trace replay, and writes per-case JSON to `benchmarks/results/latest.json`. It does not run a standard LLM baseline.

## Current tested behavior

The compiler unit suite covers distinct inputs, training and held-out validation, supported bindings and ranking rules, ambiguous cases, malformed evidence, and runtime guards. The browser suite is intended to cover the compiled workflow against new site inputs, a changed room rate, consent, trace capture, and keyless operation. Test results and generated artifacts are local and are not benchmark datasets suitable for independent research.

On 2026-12-30, this checkout passed TypeScript checking, all 23 unit tests, the production bundle build, the 120-case fixture evaluation, all 13 Playwright browser tests, and the official local scripted conformance checks for both demo sites. Playwright uses guesthouse port 18080 because this environment reserves port 8080; the local server rewrites the pinned demo origins in served text and bridge configuration without modifying upstream files. The fixture evaluation reported 110/110 applicable AgentJIT checks correct, 10 consent cases not applicable to the read-only IR, and 1/100 literal trace replay cases correct. These are synthetic fixture results, not live site or model measurements. Local conformance passed Stage 1 scripted checks with the expected HTTP warning; Harbor Tours also emitted an irreversible-action review warning because two scripted actions returned errors before confirmation could be observed. No live model evaluation ran.

## Required next experiment

The requested comparison needs three separately measured modes on equivalent tasks: a standard LLM agent, explicitly defined literal or parameterized trace replay, and AgentJIT. Build a versioned deterministic dataset with at least 100 scenario IDs and expected outcomes. Include changed and reordered inventory, empty and tied results, schema/input errors, tool failures, consent outcomes, ambiguous traces, and adversarial responses. For each mode, record per-case correctness, completion, time, guard outcomes, and model calls. Keep live-provider data separate and record token usage only when the provider returns it.

Repeat latency measurements and report sample sizes and uncertainty. Measure compilation overhead and per-run savings under the same environment before calculating break-even. Publish raw JSON and the exact command, runtime, OS, browser, and starter revision. Do not fill missing metrics with fixture values or infer a live model result from a scripted reply.

The dataset covers the supported guesthouse contract and rejection conditions. It is not the complete three-mode study requested in the project brief: the live standard-agent baseline, repeated independent timing runs, confidence intervals, and measured break-even remain unavailable. See [BENCHMARKS.md](BENCHMARKS.md) for the implemented harness boundaries.
