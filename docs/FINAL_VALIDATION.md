# Compiler validation and deployment readiness

## Reproduce

Run the checks from the repository root after installing the pinned starter and npm dependencies as described in the README.

```sh
npm run check
npm test
npm run build
npm run evaluate
npm run evaluate:compare
npm run evaluate:live
npm run test:browser
npm run conformance
```

The live command defaults to a dry run. Browser and conformance checks start local servers, so run them sequentially. Chrome is required. On Windows the official checker may need a normal desktop process environment to launch Chrome's crash handler.

## Matched comparison

The [raw comparison](../benchmarks/results/comparison-120-2026-12-30.json) records all 120 scenario IDs. `npm run evaluate:compare` writes the moving `comparison-latest.json`. All three modes share the same 100 executable read cases and expected outcomes. Ten consent cases are outside the read-only contract. Ten ambiguous inference cases concern compilation and are reported separately.

| Mode | Applicable | Passed | Failed | Rejected compilations | Safe runtime rejections | Not applicable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Literal | 100 | 1 | 99 | 0 | 0 | 20 |
| Parameterized | 100 | 59 | 41 | 0 | 50 | 20 |
| AgentJIT | 100 | 100 | 0 | 10 | 60 | 10 |

Passed includes safe runtime rejections. Rejected compilations are outside the applicable runtime count. Literal replay returns the original recorded answer without fresh calls. Parameterized replay binds new inputs into the recorded call sequence but retains the original room ID. AgentJIT infers the result dependency and ranking from training. All fresh dispatch modes use the same fixture and result checks. A fixed room can pass by coincidence. These synthetic results do not establish real model performance, latency savings or production cost savings.

The original 120-case v1 regression remains available through `npm run evaluate`. Live provider metrics and end-to-end model success rates remain unmeasured.

## Verification results

The local checkout passed TypeScript checking, 28 unit tests, 16 browser tests, the production bundle build, both deterministic evaluations and the HTTPS artifact simulation. Both sites passed the official local scripted conformance check. The checker reports the expected local HTTP warning and retains the Harbor Tours review findings below. The real model check was skipped.

An independent Sol High code review found a missing reciprocal deployment link and a quote prerequisite checked after dispatch. Both were corrected. The follow-up review confirmed the fixes. A regression test checks that the quote is rejected before permission or dispatch when no search precedes it.

## Harbor Tours review warning

The official checker reports P4 information for `website_reserve_basket` and `website_cancel_reservation` and a warning for the name `website_remove_trip_from_basket`. The pinned checker evidence shows an empty basket and an unknown reservation code. Both calls returned the site's refusal text before a dialog appeared. The site's `AssistantMount.review` calls `dialogContent` and throws the refusal before opening a dialog when `checkReservation` or `checkCancel` rejects the proposal. The native runtime invokes the confirmation callback before executing an irreversible action. The checker labels the refused proposals as unobserved because no question appeared. AgentJIT's read-only compiler is not involved in these calls.

The browser tests separately prepare a valid local basket and use an existing seeded reservation, then decline each native dialog and verify the basket and reservation remain unchanged. The official warning is retained. The checker also flags the name of `website_remove_trip_from_basket`; the upstream action describes removal of a draft basket item, which can be added again. Review that warning if the business semantics change.

Run `node scripts/diagnose-tours.mjs` for the pinned checker's local scripted evidence. It writes a temporary report under ignored `test-results`. The checker uses stand-in credentials and makes no paid model requests.

## Production status

The static preparation command builds separate sites and nginx templates under `dist/deployment`. See [deployment](DEPLOYMENT.md) for configuration. The HTTPS browser verification uses intercepted static files and simulated CORS headers. It exercises native reads and the real consent UI with scripted model responses. It does not validate an installed TLS certificate, public DNS, an actual nginx instance, or a live provider. No external deployment has been performed.

## Remaining blockers

- Live provider evaluation requires an authorized budget, credentials and current provider rates. No paid requests were made.
- Public hosting requires DNS, TLS certificates, nginx configuration and checks against the actual hosts.
- V2 currently accepts reviewed read contracts only. Native recording and the dashboard use v1. New domains require schema and adapter review.
- The finite synthetic benchmark does not measure model accuracy, statistical uncertainty or break-even.
