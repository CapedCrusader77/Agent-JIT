# Agent JIT

AI agents often spend tokens solving tasks they have already solved before. Agent JIT aims to reduce this overhead by turning successful agent executions into reusable, parameterized programs.

## How it works

- Capture a successful agent execution.
- Convert it into a reusable workflow.
- Execute the workflow with new inputs and live data.
- Fall back to the AI model when necessary.

Compatible workflows can run without additional model calls while preserving safety checks and human consent.

## Project Goals

- Reduce token consumption and execution time.
- Enable workflow reuse across the open agentic web.
- Maintain security, reliability and user control.

## Status

Currently under development.
