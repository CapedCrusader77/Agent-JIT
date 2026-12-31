# AgentJIT integration and release validation

For the later release-candidate checks, see [release preparation](RELEASE.md) and [Harbor Tours review evidence](SPEC_COMPLIANCE.md#harbor-tours-release-investigation). The implementation results below are the original baseline. Live-model evaluation and public HTTPS verification remain pending.

## Implementation

Compiler Studio compiles normalized, reviewed native receipts with the v2 schema compiler. The graph shows inferred bindings, selections and dependencies. Compilation errors appear in Studio. Guesthouse examples are scripted browser recordings. Harbor Tours can be recorded through its native console and compiled with explicitly supplied structured goals. The Pizza example trains on four synthetic menu snapshots and checks two separate held-out snapshots. Imported evidence has unverified provenance.

Workflow Runner validates v2 programs and requests per-call permission. Guesthouse reads use the mounted native runtime. Tours and Pizza reads use origin- and source-checked frame bridges with an additional local approval dialog. Declining prevents dispatch. Native booking, cancellation and ordering remain in the site's review flow. Existing v1 programs retain their version-specific interpreter.

Library records are stored with a storage version. Legacy entries are preserved and migrated on read. Invalid records are retained for recovery. Converting a v1 procedure to v2 requires recompilation from evidence.

## Supported families

- Tidewhistle Guesthouse search, optionally followed by a matching no-extras quote.
- Harbor Tours departure search and price selection. A selected tour does not establish age eligibility.
- Little Oven Pizza menu reads and minimum-price selection. The contract does not expose cart or order data.

The compiler supports reviewed read contracts and a finite set of inference rules. It cannot infer arbitrary native traces. Holdout checks establish consistency with supplied evidence, whose authenticity is not independently verified.

## Matched deterministic comparison

The [versioned raw artifact](../benchmarks/results/comparison-120-2026-12-30.json) contains 120 scenario IDs. Benchmark Lab reads this artifact and exports its raw contents. The moving comparison command writes an ignored result file.

| Mode | Applicable | Completed | Safe runtime rejection | Expected compile rejection | Unexpected failure | Not applicable | Correctness | Task completion |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Literal | 100 | 1 | 0 | 0 | 99 | 20 | 1% | 1% |
| Parameterized | 100 | 9 | 50 | 0 | 41 | 20 | 59% | 9% |
| AgentJIT | 110 | 40 | 60 | 10 | 0 | 10 | 100% | 40% |

Correctness divides completed tasks plus expected rejections by applicable cases. Task completion divides completed tasks by applicable runtime cases, excluding compilation cases. Each mode has 100 applicable runtime cases. AgentJIT additionally handles ten ambiguous compilation cases. Consent-denial cases are outside the read-only contract. These are synthetic fixtures, and no standard LLM performance metric has been measured.

## Verification

The following checks passed in this checkout.

- TypeScript checking and 44 unit tests.
- Production bundle build and 19 browser tests, including the Studio-to-Runner Pizza workflow, native permissions, fresh reads and consent.
- The original 120-case regression and the matched comparison.
- Local scripted conformance for Guesthouse, Harbor Tours and Pizza. All three site checks passed. The local HTTP warning is expected. Harbor Tours retains a P4 warning because reservation and cancellation proposals returned errors before the checker observed review, and it flags the reversible basket-removal action by name. The checker skipped real model requests.
- HTTPS artifact preparation and verification using three distinct demo origins and intercepted local static files, including native reads in all three families and peer-consent behavior.
- Live evaluation dry run and unit checks for cost preview, budget refusal and HTTPS endpoint validation. No billable requests were made.
- Fresh Sol High review of the security and migration changes. The review found no remaining security blocker after the Tours approval and visibility fixes.

The official Harbor Tours checker warning remains visible. Its reservation and cancellation proposals returned errors before a dialog could be observed. The native site's review rejects invalid proposals before opening a dialog. Browser tests exercise valid reservation and cancellation proposals with native review. The checker also flags removal of a draft basket item by name. These warnings were left intact.

## Reproduce

From the repository root, after installing the pinned starter and dependencies as described in the README, run the checks sequentially with the demo stopped.

```sh
npm run check
npm test
npm run build
npm run evaluate
npm run evaluate:compare
npm run evaluate:live
npm run test:browser -- --workers=1
npm run conformance
```

For the local HTTPS simulation in PowerShell

```powershell
$env:AGENTJIT_GUESTHOUSE_ORIGIN = "https://guesthouse.example.com"
$env:AGENTJIT_TOURS_ORIGIN = "https://tours.example.com"
$env:AGENTJIT_PIZZA_ORIGIN = "https://pizza.example.com"
npm run deploy:prepare
npm run deploy:verify
Remove-Item Env:AGENTJIT_GUESTHOUSE_ORIGIN
Remove-Item Env:AGENTJIT_TOURS_ORIGIN
Remove-Item Env:AGENTJIT_PIZZA_ORIGIN
```

## Remaining limitations

Live model quality and cost remain unmeasured. An authorized budget, current rates and credentials are required for a live evaluation. See [live evaluation](LIVE_EVALUATION.md).

Public DNS, TLS certificates, hosting configuration and real-host conformance remain to be verified. The local HTTPS simulation checks generated files and browser behavior. Three private, unpublished Site projects were created for the requested demo, but their source repositories could not be opened from this environment, so no public deployment was performed. See [deployment preparation](DEPLOYMENT.md).

## Changed files

- Workflow inference and native Pizza execution in `examples/pizza-training.ts`, `examples/pizza.ts`, `packages/schema-compiler/`, and `packages/trace-recorder/`.
- Studio, Runner bridges and local serving in `dashboard/studio.tsx`, `dashboard/main.tsx`, `scripts/build.mjs`, `scripts/serve.mjs` and `scripts/check-sites.mjs`.
- Three-origin HTTPS preparation and verification in `scripts/prepare-deployment.mjs`, `scripts/verify-deployment.mjs`, and `.github/workflows/ci.yml`.
- Coverage in `tests/schema-compiler.test.ts`, `tests/pizza-studio.spec.ts`, `tests/v2-tours.spec.ts`, and `tests/live-v3.test.ts`.
- User, architecture, deployment, benchmark and conformance documentation in `README.md` and `docs/`.

Proposed commit message

```text
feat: add Pizza workflow family and three-origin demo
```
## V3 live-evaluation readiness

The V3 harness is implemented and its browser integration smoke test passed with an injected scripted provider. That artifact is marked `source: test`. No real provider call was authorized or made, so real-model success, latency, token use and cost remain unmeasured.

The harness compiles the reviewed synthetic examples and validates the resulting programs against separate native reads. Evaluation input IDs and categories are in `benchmarks/live-dataset.ts`. Each method runs in its own browser context against the official local site runtime. Controlled read-result changes are applied consistently to the methods. Native writes and peer calls are blocked.

A live report is available only after configuration and explicit `--execute`. Configure provider prices and an approved estimated budget first. The request ceiling reserves a conservative estimate before each call, reconciles larger provider-reported usage and stops after reported overage. It cannot guarantee a provider billing ceiling when usage is missing or pricing is inaccurate. An interrupted or partially completed run retains completed rows. Credentials and raw prompts are excluded.

The dashboard accepts schema-validated JSON reports and clearly labels scripted test reports. Imported provenance is unverified. P95 latency requires at least 20 applicable samples per method and may be unavailable for methods with fewer applicable tasks. See [V3 evaluation documentation](LIVE_EVALUATION_V3.md) for setup, metrics, interpretation and exact commands.
