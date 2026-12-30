# Architecture

The optional [V3 evaluation harness](LIVE_EVALUATION_V3.md) drives the official browser runtime and the reviewed read interpreter in isolated local contexts. A Node-side controller owns provider credentials and request limits. Benchmark Lab validates imported reports before displaying their aggregates.

AgentJIT integrates a restricted workflow compiler with the pinned Agentic Web demonstrations. The application separates captured evidence, compilation, stored programs and execution.

```text
Native site runtime → opt-in recorder → reviewed trace evidence
                                            ↓
                                normalization and v2 compiler
                                            ↓
                            validated, versioned workflow
                                            ↓
                           permission-gated native read dispatch
```

## Evidence and compilation

The recorder projects approved fields from native execution events. It excludes full prompts and hidden reasoning. Compilation requires reviewed structured inputs, successful evidence, distinct training examples and a holdout. No-input workflows can use repeated empty inputs when the separate native receipts differ. The compiler infers bindings and selections within a finite hypothesis space. It validates the inferred program against held-out evidence without using the holdout to repair the program.

The supported contracts cover Tidewhistle room search and quote, Harbor Tours departure search, and Little Oven Pizza menu state. Pizza compilation uses reviewed synthetic menu examples, then Runner retrieves the live menu through the native site's read action and explicit local consent. Cart changes and order actions are excluded. Additional domains require reviewed schemas, projections, guards and adapters. Arbitrary native agent traces are outside this boundary. The original v1 compiler and workflow interpreter remain available for compatible saved workflows.

## Execution and consent

The v2 interpreter validates the program, references, inputs and tool contracts before dispatch. The browser adapter checks the current origin and registered native action, validates arguments and results, and requires permission for each call. Guesthouse runs use the same-origin host. Tours and Pizza run through origin-restricted parent-to-site messages and ask for a second local read approval in the native iframe. Each run retrieves fresh data. The compiler only admits reviewed read operations.

Irreversible actions remain with the native site and its review interface. Workflow compilation cannot authorize a booking or cancellation. Any separately offered form preparation or model assistance requires its own approval.

## Application and evidence

The dashboard provides trace inspection, compiler diagnostics, workflow execution, storage and benchmark reporting. Saved workflows carry a version and are validated on import. Existing v1 workflows remain executable through their own interpreter. Migration requires explicit handling of the source version.

The benchmark view separates bundled deterministic comparison artifacts from current-session runs. Synthetic fixtures and scripted browser model responses do not measure live model quality or cost.

See the [compiler guide](SCHEMA_COMPILER.md), [dashboard guide](DASHBOARD.md), [threat model](THREAT_MODEL.md), [deployment guide](DEPLOYMENT.md) and [validation report](FINAL_VALIDATION.md).
