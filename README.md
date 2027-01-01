# AgentJIT

<div align="center">
  <p><strong>Compile reviewed agent tool calls into deterministic, reusable workflows.</strong></p>
  <p>Trace · infer · validate · run with fresh data</p>
  <p>
    <a href="#run-the-demo">🚀 Run locally</a>
    &nbsp;·&nbsp;
    <a href="#explore-agentjit">Explore the dashboard</a>
    &nbsp;·&nbsp;
    <a href="docs/ARCHITECTURE.md">Read the architecture</a>
  </p>
  <p><strong>Node.js 22.13+</strong> &nbsp;·&nbsp; TypeScript &nbsp;·&nbsp; React &nbsp;·&nbsp; restricted JSON workflow IR</p>
</div>

> **MVP release candidate.** The local demonstration and deterministic workflow runtime are available. Public hosting, official conformance against public URLs and genuine live-model evaluation are pending. The deterministic demo needs no provider key.

## What AgentJIT does

AgentJIT learns workflow structure from reviewed examples of agent tool calls. Schema Compiler v2 infers input bindings and data-dependent selection rules from distinct training examples, then checks the compiled workflow against held-out examples. A restricted JSON IR lets the deterministic runtime retrieve fresh data from the native sites without a model call.

The runtime validates tool contracts and data flow. Native adapters check registered actions at invocation. Booking and cancellation still require the participating site's native review.

### Follow the workflow

```mermaid
flowchart LR
  A["Reviewed examples"] --> B["Compiler v2"]
  B --> C["Held-out validation"]
  C --> D["Restricted workflow IR"]
  D --> E["Guarded deterministic runtime"]
  E --> F["Guesthouse"]
  E --> G["Harbor Tours"]
  E --> H["Little Oven Pizza"]
  E --> I["Native consent for site actions"]
```

## Explore AgentJIT

| Module | What you can do |
| --- | --- |
| **Compiler Studio** | Follow guided examples for all three sites, review inferred parameters and data flow, and inspect diagnostics and generated workflow IR. |
| **Workflow Library** | Search by name, site, tool, input or workflow ID. Filter and sort workflows, favorite them across reloads, and compare two saved definitions field by field. |
| **Workflow Runner** | Enter validated inputs and execute the existing workflow with native permission checks. A saved preset never grants permission. |
| **Trace Inspector** | Search and filter recorded spans. Inspect tool arguments, responses, timing and consent events, then compare traces. |
| **Benchmark Lab** | Measure fresh site reads, compare local sessions by matching stay inputs, inspect failed checks and recheck a failed stay. |
| **Dashboard** | Review measured workflow counts, execution activity, model calls and latency. |

### Three native workflow examples

- **Tidewhistle Guesthouse** searches room availability and can request a fresh quote for the selected room.
- **Harbor Tours** searches departures and selects a fitting price candidate. The evidence does not establish children's age eligibility.
- **Little Oven Pizza** reads independent menu snapshots and identifies the unique lowest-priced item. It does not change the cart or place an order.

The project supports v1 guesthouse workflows and the v2 compiler's reviewed read contracts. A workflow comparison inspects the two saved definitions. Saving the same name creates another entry with its own ID and does not establish version history.

## Run the demo

Requirements are Node.js 22.13 or later, npm, Git and Chrome. From a fresh checkout, fetch the pinned Agentic Web starter:

```sh
git clone https://github.com/cognizant-ai-labs/agentic-web.git .upstream/agentic-web
git -C .upstream/agentic-web checkout --detach 7d00d2bb923befe3646601a513a8fcd0c816bb74
npm ci
npm run demo
```

Open the [dashboard](http://127.0.0.1:8080/dashboard/) or the [demo guesthouse](http://127.0.0.1:8080/). The [Harbor Tours](http://localhost:8081/) and [Little Oven Pizza](http://localhost:8083/) sites use separate origins. Keep the configured hostnames and ports consistent when you build and serve.

## Try the application

1. Open **Compiler Studio**, choose a guided example and compile the workflow. Inspect the training examples, inferred bindings, data dependencies and holdout results.
2. Save the compiled workflow and open **Workflow Library**. Search by tool or input path, filter by site, source, IR format or input requirements, and star useful entries. Choose **Compare** to inspect two workflow definitions. The comparison does not execute either workflow.
3. Open a workflow in **Workflow Runner**, enter an input and review its requested permissions. The runner reads fresh native data. An irreversible site action remains in its native review flow.
4. Open **Trace Inspector** to search by tool, trace or span ID, origin, date or recorded value. Filter by site, status, source and consent. Compare spans and review the two traces side by side.
5. Run a guesthouse case in **Benchmark Lab**. Compare measured sessions by workflow, arrival date, stay length and guest count. Open a failed check for its expected result, actual quote and last recorded workflow step. A recheck starts a separate session with fresh reads.
6. Use **Dashboard** to search execution history, inspect a report, start a permission-reviewed rerun, or compare the inputs, outputs, guards, model calls and latency of two executions.
7. To record more evidence, enable recording on the relevant site before a native agent turn. A live model provider may charge for requests. Use synthetic task data and inspect the trace before compilation.
8. In the runner, **Workflow governance** compares a fresh read with independently reviewed expected JSON. Approval expires after 24 hours. Shadow comparison evidence remains advisory and requires host review.

The full guides cover the [dashboard](docs/DASHBOARD.md), [compiler](docs/SCHEMA_COMPILER.md), [architecture](docs/ARCHITECTURE.md), [governance and SDK](docs/governance.md), [host shadow comparisons](docs/shadow-host.md) and [threat model](docs/THREAT_MODEL.md). Run `npm run example:sdk` for the local inventory SDK example. The [Live evaluation](docs/LIVE_EVALUATION.md) and [Live evaluation V3](docs/LIVE_EVALUATION_V3.md) guides explain configuration and budgets.

## Verify

Stop the local demo before running browser or conformance checks, which start their own servers. Run the checks sequentially:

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

For **Live evaluation V3**, `npm run evaluate:live:v3` performs a dry run by default. Live model results require separate authorization and a configured budget. Browser checks use scripted model responses and real reads from local demo sites.

The [120-case comparison](benchmarks/results/comparison-120-2026-12-30.json) evaluates deterministic fixtures. Forty runtime cases completed and sixty correctly stopped. The [validation report](docs/FINAL_VALIDATION.md) explains the denominators and known limits. **The project has no established live-LLM performance, cost or savings claim.**

## Prepare a release

The production build prepares three separate static sites. Guesthouse also serves the dashboard at `/dashboard/`. The repository can remain private. These PowerShell commands show the preparation flow with sample names:

```powershell
$env:AGENTJIT_GUESTHOUSE_ORIGIN = "https://agentjit-guesthouse.vercel.app"
$env:AGENTJIT_TOURS_ORIGIN = "https://agentjit-tours.vercel.app"
$env:AGENTJIT_PIZZA_ORIGIN = "https://agentjit-pizza.vercel.app"
npm run deploy:prepare
npm run deploy:check-vercel
npm run deploy:verify
```

See [Deploy from GitHub](docs/DEPLOYMENT.md#deploy-from-github) for the configuration. Final site IDs, deployment, DNS and public conformance require the project owner's release decisions. Local verification cannot certify public DNS, TLS or CDN headers. The [deployment runbook](docs/DEPLOYMENT.md) includes review and rollback steps.

## License and attribution

See the [release notes and license options](docs/RELEASE.md) before redistribution. The demos and runtime use the [pinned official Agentic Web starter](https://github.com/cognizant-ai-labs/agentic-web/tree/7d00d2bb923befe3646601a513a8fcd0c816bb74). Its upstream licenses apply.
