# Schema compiler v2

The [schema compiler](../packages/schema-compiler/index.ts) consumes a host-owned catalog of reviewed read contracts and normalized examples. The v2 inference and interpreter use the catalog rather than fixed site identifiers. The original [v1 compiler](COMPILER.md) remains available for older workflows.

## Contracts and inference

Each catalog entry supplies an origin, effect, argument and result schemas, optional reviewed list fields and numeric ranking fields, and an optional contextual guard. The [demo catalog](../packages/schema-compiler/catalog.ts) contains Tidewhistle search and quote contracts and the Harbor Tours departure search contract. The projections retain only reviewed data. The Tours site does not check children's ages, so the selected departure is a price candidate and does not establish age eligibility.

Supply two or more distinct training examples and at least one holdout. Each example contains an ID, structured input, ordered calls with arguments and projected results, an observed structured output, status and consent decisions. The application normalizes supported native evidence against reviewed contracts. Imported evidence is untrusted and does not authenticate its provenance.

The compiler compares input columns, constants, UTC date offsets and candidate ranked fields in prior results. It emits calls, selections and references only when the training evidence gives one explanation. Holdouts run against a private reader that checks each predicted call and argument before returning its recorded result. It checks the output and complete consumption. There is no repair using holdout data. The finite hypothesis set can reject valid tasks or agree by coincidence.

The guesthouse family infers the selected room ID as the next quote's argument. The Tours family infers the tour ID of the cheapest fitting departure. Multiple times can share a price for the same tour. A selection restricted to one output field accepts ties only when that field agrees across all tied rows. Other ties fail.

## Execution boundary

Compiler Studio separates JSON and dataset errors from inference and validation failures. For a failing receipt or replay, `EvidenceError` can identify the evidence ID, validation stage and zero-based call index. The studio displays the corresponding example and call numbers starting at one. A mismatched argument or output can include the observed and predicted values. These details stay local. A failed compilation emits no runnable program.

Programs contain at most 16 instructions. References must point backward. The interpreter checks the complete graph, input paths, allowed tool effects and output before dispatch. It validates arguments and results, applies contextual guards and requires the host's permission callback for each call. The guesthouse quote guard checks the matching fresh search and price. No write or irreversible action can enter the IR.

The [browser integration](../packages/schema-compiler/browser.ts) rechecks the mounted runtime, published network, local action effect and input schema before native dispatch. The host must provide permission UI and consent-aware dispatch. Importing a program does not establish that it was trained or approved.

See the [dashboard guide](DASHBOARD.md) for the application flow and [validation report](FINAL_VALIDATION.md) for browser evidence and limitations.
