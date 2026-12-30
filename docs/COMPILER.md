# Compiling a guesthouse procedure

This page describes the original v1 compiler. The independent schema compiler and its supported families are documented in [Schema compiler v2](SCHEMA_COMPILER.md).

This prototype tests a specific question. Can we infer **which fresh search result supplied the next quote's room ID** when the room names, dates and prices change? The compiler uses a later tool call as observable evidence. It never reads an agent's reasoning or tries to reconstruct the final chat response.

## Reproduce the browser experiment

Follow the [setup](../README.md), stop the demo and run `npm run test:browser`. The test uses the official starter's network, streaming model client, tool dispatch and business logic. Playwright supplies scripted model replies. The test model chooses a quote by reading the preceding search message. Training amounts and room IDs never enter the workflow.

For an interactive run, start `npm run demo`, open [Tidewhistle](http://127.0.0.1:8080/) and run the following in the page's developer console. Select the generated `test-results/compiler-evidence.json` when prompted. The file stays in your browser. No provider setup is necessary for these two reads.

```js
const jit = await import("/agentjit.js")
const [handle] = await window.showOpenFilePicker()
const evidence = JSON.parse(await (await handle.getFile()).text())
const { workflow, graph, validation } = await jit.compileWorkflow(evidence.training, evidence.heldOut)
console.table(graph.edges)
console.log(validation, jit.exportWorkflow(workflow))
const arrival = new Date(Date.now() + 80 * 86400000).toISOString().slice(0, 10)
const fresh = await jit.runGuesthouse(workflow, { arrival, nights: 4, party: 2 })
console.log(fresh)
```

Use Chrome on loopback for the file picker. The generated evidence includes an example of each input shape for this experiment. Dates in the training file may be historical. Choose a current future stay for live execution. The test-only rate change lasts for one isolated Playwright page.

## Supply your own examples

Each example has two fields, `input` and `trace`. Give the compiler the structured request the user actually supplied, independently of the agent's arguments. The recorder deliberately omits raw messages. For a downloaded trace, use `{ input: { arrival, nights, party }, trace: jit.importTrace(text) }`. Do not reconstruct inputs from the answer.

- Collect at least two distinct training turns and one unseen held-out turn. Vary dates, duration and guest count independently. For a quote, show different winning IDs at different list positions and distinguish price from capacity. Avoid changing multiple fields in lockstep.
- Use either one search or a search followed by a separate model step and a quote for the same stay. No extras, other tools, additional agents, remote calls, consent decisions, failures or overlapping reads are supported. A trace with only a search supports returning its fresh inventory. It cannot demonstrate a choice.
- Inputs are nonempty JSON objects containing dates and positive integers through 20, nested at most five levels with up to eight leaves. Arrays can be nested. Field names use ASCII letters followed by letters, digits or underscores. Use neutral field names because paths appear in exported JSON. Omit a parameter entirely if it should be a fixed literal. A supplied but unvarying input that matches an argument is ambiguous.
- Reject repeated execution IDs, identical tasks or duplicate search arguments within or across splits. At most 128 examples are accepted per compilation. Treat imported evidence as untrusted. Distinct IDs cannot prove independent provenance.

## What the compiler learns

1. **Align evidence.** Validate each trace against the recorder schema and check the supported local sequence. Tool spans and typed receipts establish what was attempted and returned. A span parent alone does not prove a data dependency.
2. **Infer bindings.** Build a column for each exact input path across training rows. Match a tool argument against whole columns, a stable literal or, for checkout, a date plus a varying integer number of UTC calendar days. Reject missing, unused and multiply explained bindings.
3. **Infer a dependency.** Locate each quoted ID in its corresponding inventory. Compare minimum and maximum of total price in integer USD cents and room capacity. Veto constant IDs, fixed positions, always-last choices, competing rules and unresolved ties. This is a finite hypothesis set. An unsupported business rule could match a small sample by coincidence.
4. **Lower and validate.** Emit JSON, derive a directed acyclic graph from its references, then run the same interpreter on every training and held-out example. A private validation reader checks the predicted tool and every argument before revealing that call's recorded result. It verifies complete consumption, matching room selection and quote total. A failure rejects the program. Holdouts do not resolve ambiguities or tune the rule.
5. **Execute fresh.** The browser adapter resolves only the two reviewed read actions through the starter's tool table, native dispatcher and registry. It checks the live published capability, argument contract, effect and origin. The interpreter rejects inconsistent or empty inventory, malformed prices, stale quotes, missing fields and tied winners. [The runtime](RUNTIME.md) separately handles opt-in model advice or a reviewed form draft outside the IR. Neither is available to the compiler's validation reader.

## Restricted JSON IR v1

The [schema](../packages/workflow-ir/index.ts) accepts exactly two instruction layouts. All references point to earlier definitions. Each field has a fixed meaning and type. Invalid imported JSON, executable expressions, unknown fields, extra steps, changed destinations and cyclic references are rejected before dispatch.

| Operation | Data dependency | Result |
| --- | --- | --- |
| `TOOL_CALL search` | Dates and guest count from constants, input paths or date offset | Validated live search receipt |
| `ARG_MIN` or `ARG_MAX` | `search.result.freeRooms` ranked by normalized price or capacity | One unique room |
| `GET_FIELD` | Chosen room's `roomId` | Reviewed room identifier |
| `TOOL_CALL quote` | Search arguments plus the derived room ID | Fresh matching quote in cents |
| `RETURN` | Last read | Search receipt for a two-step program, quote receipt for five steps |

The IR is data. Import with `jit.importWorkflow(json)` and explicitly call `jit.runGuesthouse(workflow, input)` after review. Import does not establish that a program was trained, validated or signed. The adapter is tied to the pinned Tidewhistle loopback site. It cannot authorize a reservation or a partner call.

## Evidence and limits

[Vitest](../tests/compiler.test.ts) includes 30 generated, distinct holdouts plus counterexamples, changed inventory, altered IR and guard failures. [Playwright](../tests/runtime.spec.ts) separately uses three recorded training runs and one held-out browser turn. It tests a further unseen input twice, changes the suite rate and checks that the result changes with no more model requests. These tests establish behavior for the supported contracts. They do not measure real model performance, general task success or production cost savings.
