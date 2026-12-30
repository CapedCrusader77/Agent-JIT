# Architecture

AgentJIT is a restricted trace-to-workflow experiment integrated with the pinned Agentic Web Tidewhistle guesthouse demo. The current implementation has four main layers:

```text
Tidewhistle runtime
  └─ opt-in TraceBus recorder ── reviewed Trace JSON
                                  ├─ compiler + held-out validator
                                  └─ dashboard inspection and storage

reviewed Workflow JSON + typed input
  └─ strict IR validation
      └─ deterministic interpreter
          └─ origin and registry checked guesthouse adapter
              └─ fresh search and optional quote reads
```

## Trace capture

`examples/guesthouse.ts` attaches `packages/trace-recorder` to the upstream engine after its UI hooks are mounted. The recorder listens to the native trace bus and wraps the existing consent and action-confirmation callbacks. Its projection schema in `packages/trace-recorder/schema.ts` allows selected local search and quote fields and model-call counters. It does not export prompt text or hidden reasoning. Recording is opt-in and the in-memory trace is cleared when disabled.

The adapter depends on the pinned upstream runtime. It does not implement a separate model client. Provider selection and calls happen in the host demo.

## Compilation and validation

`packages/compiler` requires distinct training examples and a held-out example. `packages/compiler/dataflow.ts` matches typed input leaves to observed search arguments, supports a restricted date-offset relation, and tests a finite set of room selection hypotheses. A quote receipt is used as observable evidence of a selected room. The compiler constructs one of the exact workflow shapes accepted by `packages/workflow-ir` and evaluates it against each recorded example using a private reader that releases a receipt only after the expected call and arguments have been predicted.

This is finite, domain-specific inference. It does not synthesize arbitrary programs or read model reasoning.

## Runtime

`packages/runtime` validates IR and input, requests fresh data through a host-supplied reader, and checks schema, stay arguments, inventory, unique selection, and quote price. `packages/agentic-web-adapter` binds that reader to reviewed Tidewhistle actions and validates the live origin and registered schemas. The IR cannot name arbitrary code, URLs, tools, writes, or retry behavior.

The separately initiated form preparation path is outside the compiler IR and requires the host confirmation hook. Optional model advice is also separate and requires explicit approval. Neither path is evidence that a live provider evaluation has been performed.

## User interface and evidence

`dashboard/` contains the six user-facing areas: overview, trace inspector, compiler studio, workflow runner, benchmark lab, and workflow library. Current-session execution records are distinct from bundled reference snapshots and captured turns. The local demo server in `scripts/serve.mjs` serves the dashboard and demo sites on fixed loopback origins; it is not a production server.

See [compiler design](COMPILER.md), [runtime behavior](RUNTIME.md), [dashboard guide](DASHBOARD.md), and the [threat model](THREAT_MODEL.md) for details and limitations.
