# AgentJIT

AgentJIT turns reviewed examples of native agent tool use into restricted, reusable workflows. Supported workflows retrieve fresh data through the Agentic Web runtime and can execute without a model call.

**MVP release candidate.** Public hosting, public conformance and genuine live-model evaluation are pending. See the [release notes and license options](docs/RELEASE.md) and [deployment runbook](docs/DEPLOYMENT.md). No provider key is needed for the deterministic demo.

## Supported demonstrations

- **Tidewhistle Guesthouse** searches room availability and can use the selected room in a fresh quote.
- **Harbor Tours** searches departures and selects a fitting price candidate. The source does not establish children's age eligibility.
- **Little Oven Pizza** reads its menu and infers the unique lowest-priced item from independent menu snapshots. It never changes the cart or places an order.

The v2 compiler infers bindings and selection rules from distinct training examples and checks a holdout. It accepts reviewed read contracts only. Native booking and cancellation remain subject to the site's own review. Older v1 workflows remain available through their version-specific runner.

## Run locally

Requirements are Node.js 22.13 or later, npm, Git and Chrome. Fetch the pinned starter for a fresh checkout.

```sh
git clone https://github.com/cognizant-ai-labs/agentic-web.git .upstream/agentic-web
git -C .upstream/agentic-web checkout --detach 7d00d2bb923befe3646601a513a8fcd0c816bb74
npm ci
npm run demo
```

Open the [front page](http://127.0.0.1:8080/), which introduces AgentJIT above the demo guesthouse, or go straight to the [dashboard](http://127.0.0.1:8080/dashboard/). The [Guesthouse](http://127.0.0.1:8080/#welcome), [Tours](http://localhost:8081/) and [Pizza](http://localhost:8083/) sites use separate origins by default. Keep the configured hostnames and ports consistent when building and serving.

## Use the application

1. Open **Compiler studio** and select Tidewhistle Guesthouse, Harbor Tours or Little Oven Pizza. Follow the walkthrough, inspect the recorded calls or synthetic menus and choose **Compile workflow**. Expand **Holdout results** to check what matched. **My traces** appears when you record or import a turn.
2. Inspect the inferred bindings, selection rules, data dependencies and diagnostics. Save the validated workflow or open it in **Workflow runner**.
3. Enter a new input and review the requested permissions. The runner retrieves fresh native data. Irreversible actions remain in the site's native review flow.
4. To collect additional evidence, enable recording on the relevant demo site before a native agent turn. Live model turns may incur charges. Use synthetic task data and review the recorded evidence and structured inputs before compiling.
5. Search **Trace inspector** by tool, ID or recorded value. Filter by site, source, status and consent, then choose **Compare traces** to review timing, tool receipts and consent changes side by side.
6. Open **Benchmark lab** to [compare measured sessions](docs/DASHBOARD.md#compare-benchmark-sessions), inspect failed checks and recheck failed stays. The separate versioned comparison uses synthetic fixtures and does not measure live model accuracy or cost.
7. Save named input presets in **Workflow runner**. On **Dashboard**, open a run to review its inputs for a fresh execution, or choose **Compare runs** to inspect changed fields, guards, model calls and latency. Saved inputs never grant permission.
8. In the runner, use **Workflow governance** to compare a fresh read with independently reviewed expected JSON. A successful review expires after 24 hours. Select a saved v2 candidate for shadow comparisons, approve the reads, and compare two distinct inputs before explicitly approving the candidate.

See the [dashboard guide](docs/DASHBOARD.md), [compiler guide](docs/SCHEMA_COMPILER.md), [architecture](docs/ARCHITECTURE.md), [governance and SDK guide](docs/governance.md), [host shadow guide](docs/shadow-host.md) and [threat model](docs/THREAT_MODEL.md) for boundaries and controls.

The runner checks sealed contracts before execution, and native adapters recheck
registered actions at invocation. Run `npm run example:sdk` for the local
inventory SDK example. Shadow promotion evidence is advisory and requires trusted
host review.

## Verify

For the opt-in end-to-end model comparison, see [Live evaluation V3](docs/LIVE_EVALUATION_V3.md). The default command `npm run evaluate:live:v3` performs a dry run without provider requests. Live results require separate authorization and a configured budget.

Stop the demo before running checks that start local servers. Run browser and conformance checks sequentially.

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

The live command defaults to a dry run. See [live evaluation](docs/LIVE_EVALUATION.md) for secure configuration and explicit budget approval. Browser tests use scripted model responses and actual local site reads. Results and limitations are in the [validation report](docs/FINAL_VALIDATION.md).

## Prepare a release

The release build produces three independent static sites, each with its own Vercel configuration. Guesthouse serves the dashboard at `/dashboard/`. Tours and Pizza run at their own origin roots. The repository can remain private. The following PowerShell commands use sample names for an offline rehearsal.

```powershell
$env:AGENTJIT_GUESTHOUSE_ORIGIN = "https://agentjit-guesthouse.vercel.app"
$env:AGENTJIT_TOURS_ORIGIN = "https://agentjit-tours.vercel.app"
$env:AGENTJIT_PIZZA_ORIGIN = "https://agentjit-pizza.vercel.app"
npm run deploy:prepare
npm run deploy:check-vercel
npm run deploy:verify
```

Vercel can also build the three sites straight from this repository. See [Deploy from GitHub](docs/DEPLOYMENT.md#deploy-from-github).

Use a separate shell for local demo and conformance commands. The [deployment runbook](docs/DEPLOYMENT.md) covers final site IDs, owner approval, deployment, verification and rollback. Local verification intercepts HTTPS requests. It cannot certify DNS, TLS or the hosting CDN.

The [120-case comparison](benchmarks/results/comparison-120-2026-12-30.json) measures deterministic fixtures. Forty runtime cases completed and sixty correctly stopped. The [validation report](docs/FINAL_VALIDATION.md) explains how safe rejections count toward correctness. **No live LLM performance, cost or savings claim is established.**

The demos and runtime come from the [pinned official starter](https://github.com/cognizant-ai-labs/agentic-web/tree/7d00d2bb923befe3646601a513a8fcd0c816bb74). Their upstream licenses apply.
