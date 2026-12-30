# Recorder and compiler threat model

## Assets and trust boundaries

Protect provider credentials, guest data, booking authority and the accuracy of execution records. The dashboard and guesthouse share an origin. Trusted code on that origin can access browser state. AgentJIT provides no isolation against a compromised page, browser extension or developer console.

Treat model output, tool data, imported traces and imported workflows as untrusted. A structurally valid file can be fabricated. Review inputs, bindings, selections and permissions before execution. Holdout validation checks consistency with supplied evidence and does not authenticate its provenance.

## Recording

Recording is opt-in. The recorder projects reviewed fields from native events and forwards existing consent callbacks. Disabling recording detaches observers and clears its last in-memory copy. Downloaded traces and the host site's own history have separate lifetimes.

Structured capture is limited to guesthouse search and no-extras quote and Tours departure search. Dates and party sizes can be personal. Use fictional data. Prompts, hidden reasoning, provider credentials, unreviewed arguments and unrestricted result text are excluded. Incomplete or overlapping turns are discarded. Recording cannot prevent the native host from performing actions.

Trace import validates bounded fields, span relationships and counters. Importing data performs no dispatch. Runtime receipts depend on the pinned upstream event format and may omit a projection when association fails.

## Execution and consent

The v2 interpreter accepts a bounded, acyclic instruction sequence using the host's reviewed read catalog. It validates arguments, result shapes, references and contextual guards. Permission is required for each call. The browser adapter checks the native origin, registered action and schema before dispatch. The v1 runner retains its separate restricted grammar.

The Tours bridge accepts messages only from the configured guesthouse origin and its actual parent window. It requires a matching dashboard grant and a separate local approval for each read. A compromised parent can forge parent-supplied grants, but the bridge still requests local approval. Cross-origin message checks do not authenticate individual users. The native site's review remains responsible for irreversible actions.

Workflow imports are capped at 512 Ki characters. IndexedDB migration preserves legacy programs and skips invalid records without deleting them. Imported programs remain unsigned and may represent an unintended task. Schema checks cannot detect an implementation change behind an identical registered contract.

The original chat path can communicate with the selected provider and approved peers. Separately offered form preparation and advisory model calls require approval. Provider profiles and native site history may persist outside AgentJIT storage. Use isolated browser profiles and avoid real booking data.
