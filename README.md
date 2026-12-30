# Agent JIT

AI agents often spend tokens solving tasks they have already solved before. Agent  JIT aims to reduce this overhead by turning successful agent executions into reusable, parameterized programs.

## How it works

- Capture a successful agent execution.
- Convert it into a reusable workflow.
- Execute the workflow with new inputs and live data.
- Fall back to the AI model when necessary, with explicit user approval.

Compatible workflows can run without additional model calls while preserving safety checks and human consent.

## Project Goals

- Reduce token consumption and execution time.
- Enable workflow reuse across the open agentic web.
- Maintain security, reliability and user control.

## Status

Currently under development.

The [schema compiler v2](docs/SCHEMA_COMPILER.md) also supports Harbor Tours departure selection using reviewed read contracts. The original dashboard and trace recorder remain available. See the [validation report](docs/FINAL_VALIDATION.md) for matched benchmark results, conformance findings and remaining blockers.

Use `npm run evaluate:compare` for the three deterministic replay modes. The [optional provider command](docs/LIVE_EVALUATION.md) defaults to a dry run. [HTTPS deployment preparation](docs/DEPLOYMENT.md) creates local artifacts without publishing them.

AgentJIT learns a read-only procedure from repeated browser turns on Cognizant's Tidewhistle Guesthouse example. It can compile a room search or a search followed by a quote. The program contains argument bindings and a selection rule. Each execution requests fresh results through the guesthouse's official runtime.

**Automated proof** — with the starter and dependencies installed, run `npm run test:browser`. Chrome records three training examples and a separate holdout, then runs the exported workflow twice for the same unseen stay. The test changes a suite's price between runs and checks the chosen room changes without another model request. A separate test uses the unmodified model configuration with no key, blocks all external requests and checks all five instructions. See [compiler usage and limits](docs/COMPILER.md).

## Run locally

Use Node.js 22.13+ (tested on 24.19), npm, Git and Chrome. The workspace already has the pinned starter in `.upstream/agentic-web`. For a fresh checkout, fetch it once.

```sh
git clone https://github.com/cognizant-ai-labs/agentic-web.git .upstream/agentic-web
git -C .upstream/agentic-web checkout --detach 7d00d2bb923befe3646601a513a8fcd0c816bb74
```

```sh
npm ci
npm run demo
```

### Open the dashboard

Open [AgentJIT](http://127.0.0.1:8080/dashboard/) in Chrome. In **Compiler studio**, choose **Compile workflow** to learn from three recorded test turns and validate on a fourth. Inspect the graph, save the program, then run it with a new stay in **Workflow runner**. This path works without a model key.

The dashboard includes measured reference runs. Choose **This session** to see only local executions. **Benchmark lab** runs fresh checks against the guesthouse. A model comparison requires a compatible recorded turn. See the [dashboard guide](docs/DASHBOARD.md) for data sources, controls and verification.

### Run with zero model calls

1. Open [Tidewhistle](http://127.0.0.1:8080/) and expand **AgentJIT workflow runner** in the assistant section. The site's regular chat may ask for a provider key. The workflow works without one.
2. Select [examples/lowest-price.workflow.json](examples/lowest-price.workflow.json). This is the compiler's exported program, checked against new browser training runs in the tests. It contains no room IDs or prices.
3. Enter a future arrival date, number of nights and guest count in the input JSON. Start with the supplied defaults. Choose **Run workflow**. Inspect the live quote, step timings and model count.
4. Optionally select **Review filling the booking form** to request a separate site confirmation after the fresh quote. Confirming changes the page's draft and clears extras. It never places an order or reservation. Declining leaves the form unchanged.
5. **Offer model help if blocked** is off by default. Eligible guard failures can offer one explicitly approved, potentially billable advisory response. The agent has no tools on this path. See [runtime behavior](docs/RUNTIME.md).

### Record a training turn

1. Open [Tidewhistle](http://127.0.0.1:8080/). The peer [Harbor Tours](http://localhost:8081/) is served separately. Use these exact hostnames and ports because the manifests and bridge check origins.
2. For a live turn, configure the starter's **AI model settings** with a supported provider and model. Use an isolated browser profile and synthetic data. A live model may incur charges. The site may reload after setup.
3. In the assistant section, enable **Record AgentJIT traces** before sending a message. Try “Check availability for two guests for three nights starting six weeks from today. Show prices. Do not book.”
4. Choose **Download last trace** after the turn. Search and no-extras quote calls have separate structured projections. Save the typed task input alongside each trace. The model chooses its tools. Extra calls, including a preliminary state lookup, will prevent compilation in this version.
5. Uncheck recording to detach and clear AgentJIT's last in-memory trace. Close the server with Ctrl+C. The host's own history, provider settings and downloaded files have separate lifetimes.

## Verify without a key

Stop the demo first so both ports are free. Run the browser checks sequentially. Each starts its own servers.

```sh
npm run check
npm test
npm run evaluate
npm run test:browser
npm run conformance
```

Vitest uses the upstream TraceBus. Playwright supplies scripted model responses over the starter's streaming interface and drives actual website actions and dialogs in Chrome. The conformance command runs the official local scripted checks against both starter sites. No test measures live inference cost or quality.

Inspect `test-results/keyless-run.json`, `test-results/compiled.workflow.json` and `test-results/compiler-evidence.json` after the browser run. The evidence contains the actual training and validation exports, graph, new quotes and observed additional model requests. Model replies and token counters are fixtures. The site calculates the room data. The next browser test run replaces these files.

## Code map

- [Compiler](packages/compiler/index.ts) separates training from held-out validation. [Data-flow analysis](packages/compiler/dataflow.ts) infers bindings and exposes the graph.
- [Restricted JSON IR](packages/workflow-ir/index.ts) validates workflows. The [interpreter](packages/runtime/index.ts) uses a [read-only starter adapter](packages/agentic-web-adapter/index.ts).

- [Recorder and adapter](packages/trace-recorder/index.ts) exports `attachRecorder(engine, publish)`. Call its returned function to detach. A null publication means the recorder discarded an incomplete turn.
- [Version 1 schema](packages/trace-recorder/schema.ts) defines `Trace`, `exportTrace(trace)` and `importTrace(json)`. Import validates data and never runs it.
- [Browser integration](examples/guesthouse.ts) attaches after the host's UI hooks. [Local server](scripts/serve.mjs) adds the module to the served guesthouse HTML in memory. The upstream checkout remains unchanged.
- [Specification assessment and test results](docs/SPEC_COMPLIANCE.md) covers the official integration points and blockers. [Threat model](docs/THREAT_MODEL.md) explains what leaves the runtime and what stays private.
- [Architecture](docs/ARCHITECTURE.md), [evaluation status](docs/EVALUATION.md), [benchmark boundaries](docs/BENCHMARKS.md), [deployment status](docs/DEPLOYMENT.md), and [limitations](docs/LIMITATIONS.md) describe the current implementation and evidence limits.
- [Implementation audit](docs/IMPLEMENTATION_AUDIT.md) records current findings, severity, evidence, and release blockers. Its verified checks are from the current checkout; historical dashboard data and fixture-backed model runs are labeled separately.

The demos and runtime come from the [official starter](https://github.com/cognizant-ai-labs/agentic-web/tree/7d00d2bb923befe3646601a513a8fcd0c816bb74). Their upstream licenses apply.
