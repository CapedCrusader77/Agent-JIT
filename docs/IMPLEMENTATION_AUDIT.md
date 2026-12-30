# AgentJIT implementation audit

**Audit date:** 2026-12-30

**Revision:** `666b1cfef054b56222ad014b86b3fdf779220564`

**Scope:** source, tests, package configuration, scripts, frontend, docs, and the pinned Agentic Web starter at `7d00d2bb923befe3646601a513a8fcd0c816bb74`.

This is a code and configuration audit of the checkout. It does not treat the historical numbers in project notes as current measurements. Findings below distinguish implementation present in source from behavior exercised by deterministic tests and behavior requiring a live model or public deployment.

## Findings

| Severity | Status | Finding | Evidence | Remediation |
| --- | --- | --- | --- | --- |
| High | Open | There is no public HTTPS deployment or production environment configuration. The demo is a fixed loopback server, and the runtime adapter targets Tidewhistle at `127.0.0.1:8080`. | `scripts/serve.mjs`, `packages/agentic-web-adapter/index.ts`, `docs/SPEC_COMPLIANCE.md` | Select and document a production host and supported deployment model, then validate manifest origins, CORS, runtime URLs, assets, and official non-local conformance against the deployed site. Do not claim production readiness until that run passes. |
| High | Open | Genuine provider-backed AgentJIT evaluation is not evidenced. The provider integration belongs to the upstream site; the checked-in browser tests use scripted model replies and fixture usage counters. | `tests/runtime.spec.ts`, `tests/dashboard.spec.ts`, `dashboard/data/recordings.json`, `docs/COMPILER.md` | Add an opt-in evaluation command that records provider identity, real request counts, returned usage, timings, sample IDs, and failures without storing prompts or chain-of-thought. Run it only with valid credentials and synthetic inputs. |
| High | Open | The compiler and interpreter support one local guesthouse contract and two fixed workflow shapes. They do not implement general tool/schema inference, product comparison, travel search beyond this demo, arbitrary nested result selection, tool-failure recovery, or broad workflow synthesis. | `packages/workflow-ir/index.ts`, `packages/compiler/index.ts`, `packages/compiler/dataflow.ts`, `packages/runtime/index.ts` | Keep the restricted scope explicit. Expand only with versioned contracts, independent training and held-out scenarios, ambiguity rejection, and runtime security tests for each new operation. |
| High | Partial | A new 120-case deterministic fixture dataset and runner cover supported guesthouse behavior, changed data, response ordering, expected guards, and ambiguous inference. They compare AgentJIT with one literal stored receipt, but do not provide a standard LLM baseline, repeated measurements, uncertainty estimates, or measured break-even. | `benchmarks/datasets/scenarios.json`, `benchmarks/evaluate.ts`, `scripts/evaluate.mjs`, `docs/BENCHMARKS.md` | Keep the fixture result clearly separate. Add equivalent live or deterministic baselines and repeated controlled measurements before making comparative performance claims. |
| Medium | Partial | A GitHub Actions workflow now runs dependency installation, type checking, unit tests, the build, Playwright browser tests, and local scripted conformance using the pinned starter. It has not yet run on GitHub, and the project has no lint script. | `.github/workflows/ci.yml`, `package.json` | Confirm the first hosted run passes. Add lint only with a chosen linter and project configuration; until then, CI does not claim lint coverage. |
| Medium | Partial | Architecture, evaluation protocol, benchmark boundaries, deployment status, and limitations are now documented. The research-style technical report and release files remain incomplete; there is no changelog, contribution guide, security policy, or license file. | `docs/ARCHITECTURE.md`, `docs/EVALUATION.md`, `docs/BENCHMARKS.md`, `docs/DEPLOYMENT.md`, `docs/LIMITATIONS.md`; no `docs/TECHNICAL_REPORT.md`, `CHANGELOG.md`, `CONTRIBUTING.md`, `SECURITY.md`, or license file | Write the technical report only after verifying genuine references and experimental evidence. Add release metadata and license only after confirming the intended license and version. |
| Medium | Partial | Local test origins are configurable; Playwright uses guesthouse port 18080 and Harbor Tours port 8081. All 13 browser tests pass. Official local scripted conformance passes Stage 1 for both sites but emits the expected HTTP warning and a Harbor Tours irreversible-action review warning. | `scripts/serve.mjs`, `scripts/build.mjs`, `playwright.config.ts`, `scripts/check-sites.mjs`; 2026-12-30 browser and conformance runs | Investigate the Harbor Tours warning in the upstream fixture without weakening conformance. Keep local HTTP and production HTTPS results distinct. |
| Low | Fixed | npm audit identified esbuild in the affected Windows development-server range. The direct dev dependency and lockfile were updated to `^0.28.1`; the follow-up audit reported zero vulnerabilities. | `package.json`, `package-lock.json`; `npm audit --json` on 2026-12-30 | Keep the lockfile updated and rerun the audit with dependency updates. |

## Verified positive controls

- The IR uses strict Zod schemas, fixed tool names and origins, bounded paths, and only two statically defined workflows. The interpreter accepts a host-supplied reader capability and has no dynamic code execution path.
- The recorder projects selected fields from the upstream event bus and omits prompt/message content, provider call IDs, headers, and arbitrary response text. It forwards host consent and action-confirmation decisions.
- The optional form fill is separate from the workflow IR and revalidates the registered action and reviewed proposal before execution. Its catch path does not automatically retry after an uncertain write result.
- After fetching the documented pinned upstream starter, `npm run check` passed, `npm test` passed (23 tests), and `npm run build` passed on this checkout.

## Verification limits

The 23 passing unit tests and successful production bundle build are current deterministic results. The browser suite, official local conformance, live model evaluation, 100-scenario research benchmark, production deployment, and public conformance were not verified in this session. Historical dashboard snapshots and fixture-backed scripted responses are not live model results. The official starter used for the local checks is pinned to the revision stated above.
