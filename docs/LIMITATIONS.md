# Limitations

This repository is a local, domain-specific prototype. The implementation audit records unresolved release blockers in [IMPLEMENTATION_AUDIT.md](IMPLEMENTATION_AUDIT.md).

## Supported behavior

- The compiler accepts the Tidewhistle guesthouse's reviewed room-search action and, optionally, a later no-extras quote action.
- Its input inference covers bounded JSON leaves containing ISO dates and positive integers. Checkout may be inferred as an input date plus a varying number of days.
- Selection inference checks only minimum or maximum of room price in cents or capacity, and rejects ties and ambiguous candidates.
- The runtime executes a fixed search-only or search-select-quote workflow and performs fresh reads through the known local guesthouse adapter.
- Booking form preparation is a separate reviewed UI action, not a compiled workflow operation.

## Unsupported claims and behavior

- AgentJIT is not a universal compiler for agent behavior, arbitrary program synthesis system, or general-purpose execution engine.
- Current evidence does not establish product comparison, broad travel search, arbitrary tools, general nested-object dependency inference, multi-agent workflows, or successful recovery from tool failures.
- Fixture-backed tests do not establish live LLM quality, real token savings, provider cost, or a live-model speedup.
- The existing benchmark does not establish the requested three-mode research comparison, 100-scenario coverage, confidence intervals, or measured break-even.
- Local scripted specification checks, even when passing, do not establish live cross-origin behavior or public production conformance.
- Captured/imported traces are unsigned observations and are not proof of independent provenance, authorization, payment, or server-side effects.

Use [COMPILER.md](COMPILER.md) and [THREAT_MODEL.md](THREAT_MODEL.md) before interpreting or running imported workflows.
