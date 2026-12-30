# Recorder and compiler threat model

## Assets and boundaries

Protect router keys, private context, guest data, booking authority and the accuracy of execution records. The caller page, starter runtime and local recorder code share one JavaScript context. Trusted code on that origin can access the same browser state. This adapter provides no isolation against a compromised page, extension or developer console.

Treat model output, peer instructions, tool data and trace imports as untrusted. Keep operator approval in the runtime. Recording and compilation are passive. Explicit workflow execution can issue up to two local reads. Outside the IR, the [runtime](RUNTIME.md) offers separate confirmation for a reversible form draft or one advisory model call. Neither permission is serialized. The original chat path still communicates with the selected router and approved sites.

## Controls in this increment

- Opt in before a turn. The UI retains one completed projection in memory. Disabling recording detaches the observers and clears that copy. A downloaded file persists until its owner removes it.
- The native bus can contain sensitive data. Never copy its event list or export. Select fields explicitly. Omit prompts, model messages, hidden reasoning, stream updates, private context, URLs with paths or credentials, provider call IDs, headers, error text and unreviewed arguments and results.
- Only the exact local guesthouse search and no-extras quote actions are eligible for structured capture. Keep ISO dates, guest count, success, known room IDs, capacity and a constrained price format. Dates and occupancy may still be personal. Use fictional stays. Unknown names or hosts collapse to a fixed label. Unknown outcomes and business refusals remain distinct.
- Reject malformed imports with a strict versioned Zod schema, bounded fields, a 512 Ki-character JSON limit, unique span IDs, earlier parents and matching model counts. Limit a trace to 256 spans and 64 decisions. Discard overlapping or incomplete turns. These limits do not bound the starter's own event log.
- Forward every existing confirmation and action exactly once. The recorder does not authorize, retry, replay or recover operations. It cannot prevent the original host from performing writes. Use the synthetic examples only.
- Render status via text content. Import performs no network access or code execution. A valid file can still be fabricated. Never treat it as evidence of authorization, a verified transaction or a workflow to run.

## Compiled reads

The [compiler](COMPILER.md) accepts at most 128 examples. Its private validation reader releases each recorded result only after predicting that call. Every live run validates the program and input before dispatch. The workflow importer caps JSON at 8,192 characters. Fixed instruction layouts prohibit arbitrary code, cycles, URLs, writes, retries and peer tools. The live adapter checks the actual origin, front agent, manifest, toolbox, effect, availability and registered input schemas on every call. It passes no user key, private context or model client to the dispatcher. The existing registry enforces its own timeout.

A valid workflow may still encode the wrong task. Review input paths, constants, tool arguments and ranking before invoking an imported program. Workflows and local evidence files are unsigned. A changed implementation behind an identical registration cannot be detected by schema checks. Unexpected result shapes or inconsistent quotes fail closed.

## Residual risks

The starter stores its own history and may store BYOK profiles. Clearing AgentJIT does not clear those. Avoid shared browser profiles, secrets in chat and real booking data. Never publish native traces. The two sites use different loopback hostnames to separate origin state and avoid shared loopback cookies.

Runtime display hosts omit the scheme. V1 maps only the known demo hosts to the configured origins for reporting. Never use inferred origins for access control. Receipt association relies on the pinned runtime's serialized header. A missing match omits the structured payload. UI decision events do not cover remembered grants, other windows or later forms. The recorder cannot verify a server-side effect from a successful return. See [integration blockers](SPEC_COMPLIANCE.md#technical-blockers-and-next-milestones) before extending the executor.
