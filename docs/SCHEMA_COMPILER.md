# Schema compiler v2

The original v1 compiler remains available for recorded Tidewhistle turns and the dashboard. It hard-codes Tidewhistle tool names, receipt types and two layouts. The v2 compiler in [schema-compiler](../packages/schema-compiler/index.ts) consumes a host-owned catalog of read contracts and normalized examples. It has no site identifiers in its inference or interpreter.

## Contracts and inference

Each catalog entry supplies an origin, effect, argument and result schemas, optional reviewed list fields and numeric ranking fields, and an optional contextual guard. [The demo catalog](../packages/schema-compiler/catalog.ts) contains Tidewhistle search and quote contracts and the independent Harbor Tours departure search contract. The projections retain only reviewed data. Unfit departures are excluded using the site's problem and price fields. The site does not check children's ages, so a selected departure is a price candidate and does not establish age eligibility.

Supply two or more distinct training examples and at least one holdout. Each example contains an ID, structured input, ordered calls with arguments and projected results, an observed structured output, status and consent decisions. Examples must come from a trusted recorder or a reviewed fixture. The v2 API does not authenticate provenance. It rejects consent-bearing or failed examples and catalogs containing non-read tools at the point of use.

The compiler compares input columns, constants, UTC date offsets and candidate ranked fields in prior results. It emits calls, selections and references only when the training evidence gives one explanation. Holdouts execute the resulting program with a private reader that checks each predicted call and argument before returning its recorded result. It checks the output and complete consumption. There is no repair using holdout data. The finite hypothesis set can reject valid tasks or agree by coincidence.

The guesthouse family infers the selected room ID as the next quote's argument. The Tours family infers the tour ID of the cheapest fitting departure and returns that ID. Multiple times can share a price for the same tour. A selection restricted to one output field accepts ties only when that field agrees across all tied rows. Other ties fail. A field-restricted selection cannot supply any other field to a later call.

## Execution boundary

Programs contain at most 16 instructions. References must point backward. The interpreter checks the complete graph, input paths, allowed tool effects, and output before dispatch. It validates arguments and results, applies contextual guards and requires the host's permission callback for each call. The guesthouse quote guard checks the matching fresh search and price. No write or irreversible action can enter the IR. The existing booking form handoff remains separately reviewed by the native site.

[Browser integration](../packages/schema-compiler/browser.ts) rechecks the mounted runtime, published network, local action effect and input schema before using native dispatch. It only dispatches on the current origin. A host must implement real permission UI and consent-aware dispatch for any additional origin. Importing a program does not establish that it was trained or approved. Do not call the permission callback with unconditional approval in an interactive product.

The new compiler is demonstrated using synthetic training and holdout evidence for both families. The browser test runs the inferred Tours program through the actual pinned site's read dispatcher. The existing browser recorder and dashboard continue to use v1. General v2 capture of arbitrary native agent turns and a v2 dashboard are future work.
