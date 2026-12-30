# Running a compiled workflow

The [interpreter](../packages/runtime/index.ts) executes the restricted JSON instruction list in order. The [session](../packages/runtime/session.ts) handles deadlines, single-flight execution, reporting, review and help. Only trusted page code supplies these capabilities. They cannot be embedded in a workflow.

## Browser API

On the served guesthouse, use the runner in the assistant section or import the module below. Supply the reviewed workflow object from [the generated example](../examples/lowest-price.workflow.json) or from `compileWorkflow`.

```js
const jit = await import("/agentjit.js")
const arrival = new Date(Date.now() + 80 * 86400000).toISOString().slice(0, 10)
const controller = new AbortController()
const report = await jit.executeGuesthouse(workflow, { arrival, nights: 3, party: 2 }, {
  signal: controller.signal,
  timeoutMs: 90000,
  offerFallback: false,
  prepareForm: false,
})
console.table(report.events)
console.log(report.status, report.modelCallCount, report.output)
```

Call `controller.abort()` to stop a pending execution. The default limit is 90 seconds and the maximum is 180 seconds. The smaller `runGuesthouse(workflow, input)` API returns the fresh receipt or throws. It has no optional form or advice path.

## Execution and guards

- Validate the entire program and input shape before dispatch. Check positive guest count, capacity, ISO dates and a stay of 1–14 nights. The owner site enforces its additional rules.
- Resolve each read against the mounted network, manifest, front agent, toolbox and registered schema. Use the [native runner adapter](../packages/agentic-web-adapter/index.ts) for the exact local read. Missing permissions, private context requirements and changed effects stop execution. Checks cover the loaded site, not a background refresh of its deployment.
- Compare echoed arguments, validate room IDs and prices, and reject duplicates, empty results or nonunique winners. The quote must agree with both the selected room and current total. The result comes from the new receipt.
- A session accepts only one active workflow on the same runtime. The native registry cannot always cancel a dispatched handler. A deadline stops subsequent steps and ignores late results. The lock remains until the underlying operation settles. A pending native review dialog may remain visible until dismissed. Late approval after cancellation cannot initiate the write.
- Events record step, operator, phase and elapsed milliseconds. The report counts actual model-call starts on the mounted TraceBus. Concurrent chat activity can contribute to this count. Unexpected model activity during interpretation blocks further steps. Use an idle isolated tab when measuring.

## Decisions outside the program

| Situation | Behavior |
| --- | --- |
| Fresh matching quote and form review explicitly requested | The [form handoff](../packages/agentic-web-adapter/prepare.ts) creates one native registry proposal. The site's dialog shows the origin, stay and empty extras. Only an affirmative answer permits the exact draft operation after permission and payload revalidation. |
| Visitor declines or permission changes during review | Stop. No write, retry or model fallback. |
| Uncertain form receipt, timeout or interruption during handoff | Report an unknown outcome. Inspect the form before another attempt. No automatic retry. There is no durable idempotency across separate user-initiated runs. |
| Empty inventory, tied selection, changed total or schema drift | Block by default. If help was requested and a model is configured, show the destination, stay details and cost warning before a single optional request. |
| Model help approved | The [fallback adapter](../packages/agentic-web-adapter/fallback.ts) runs the site's front agent through an isolated official engine and the selected client. It sends the public agent instructions, bounded task fields and guard reason. No prior chat, private context, raw site responses, tools or actions are available. A proposed tool call is rejected. Advice is displayed as text and never interpreted as a fresh quote. |
| Invalid input, origin or policy failure, expired permission, cancellation or unknown result | No automatic model call. Correct the cause or inspect the site. |

No path places a reservation or sends payment. Tool and model permissions are independent. Enabling an option is never the approval itself.

## Evidence

Run `npm run test:browser` with port 8081 free. Playwright uses guesthouse port 18080 because this Windows environment reserves port 8080. Set `AGENTJIT_GUESTHOUSE_ORIGIN` and `AGENTJIT_TOURS_ORIGIN` to select other local ports. The keyless test loads the normal guesthouse manifest in a clean Chrome context and blocks and counts all traffic except same-origin GETs. It also checks the runtime counter and ordered instruction log. Inspect `test-results/keyless-run.json`. A separate experiment changes a suite's price and reruns the same compiled program on the same unseen input. The training and fallback model responses in these tests are scripted. The starter actions, price calculation, permission checks and review dialogs run in the browser.
