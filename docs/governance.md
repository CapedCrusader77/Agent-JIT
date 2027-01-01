# Contract review, testing and shadow runs

The governance API is available in `packages/governance` and in the built
`agentjit-governance.js` module. The SDK and property runner are exported there
as well. The existing version 1 and version 2 workflow formats remain readable.
A legacy workflow needs an explicit review and seal before using the governed
execution path.

## Contract drift and seals

A host supplies its catalog, reviewed descriptors, a live descriptor reader,
a permission callback and a native dispatcher. Descriptors include the tool,
origin, effect, input and output JSON schemas, selection policy and a behavior
version. Increment the behavior version when implementation, validation,
authorization or result semantics change without a schema change.

Use `describeCatalog` to produce descriptors for review. Store the approved
snapshot in trusted storage. Use `sealProgram` during review and store the
returned seal alongside the program. Loading a saved program must preserve its
original seal. `runReviewedProgram` checks the seal, requests permission per
read and compares the current host descriptor against the reviewed one before
dispatch. Missing descriptors, changed contracts and denied permissions stop
execution. SHA-256 fingerprints identify canonical JSON content. They do not
authenticate a reviewer or prove that a server is trustworthy.

The host must obtain live descriptors from its actual registry and enforce
authorization atomically in its dispatcher. The bundled native adapters also
check the live schema, effect, origin, published description and handler source
against reviewed pins. Changes behind a native wrapper can require a separate
review even when the wrapper is unchanged.

## Workflow revalidation

`bindReview` binds reviewer-supplied test cases and expected outputs to the
program and its reviewed contracts. Persist the evidence in trusted storage.
`revalidate` checks the binding and age, then performs fresh authorized reads
for each case. Its states are `valid`, `stale`, `missing` and `failed`.
Expected results are exact JSON comparisons. A changed live result can therefore
fail revalidation even when the workflow remains structurally sound.
Revalidation never grants permission or activates a workflow.

## Shadow execution

`shadowCompare` requires seals for both programs and an explicit permission
callback. It executes both read paths independently and compares their outputs.
Every call requires its own permission. Only reviewed read contracts are
accepted. The API accepts no write, model or activation capability.

`promotionGate` checks matching comparisons, distinct input fingerprints and
the requested minimum count. Its approval argument and results are caller
supplied. The returned eligibility is advisory. The host must independently
authenticate the reviewer and evidence before any promotion. There is no
automatic promotion operation.

## Developer SDK

Run `npm run example:sdk` for a standalone local inventory example. It uses
`defineRead` for typed arguments and results, `createDeveloperSdk` for the
permission boundary, and a checked-in reviewed descriptor. The call builder
checks tool names and argument keys during TypeScript compilation. Bindings and
results are checked again at runtime. The example seals its newly authored
program for demonstration. Persist that seal during review for production use.

## Property-based security tests

`checkProperty` runs a bounded deterministic generator and assertion.
Supply a seed, case count, generator and property. On failure it returns the
seed, case index, generated input and error so the same run can be replayed.
`seededRandom` is intended for test data only. The test suite exercises denied
permissions, schema limits, contract changes during consent, stale seals,
revalidation expiry and shadow permission boundaries.

Run `npm test`, `npm run check` and `npm run build` for the local checks.
