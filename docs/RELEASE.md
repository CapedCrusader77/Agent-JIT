# AgentJIT MVP release candidate

**Unpublished.** No public URL, release tag, live-model comparison or AgentJIT license is claimed here. The release base is `5300704` on `main`. Follow the [deployment runbook](DEPLOYMENT.md) before announcing a demo.

## Draft release notes

AgentJIT compiles reviewed native tool receipts into a restricted JSON program. The schema compiler infers input bindings and selection rules, validates independent examples and rejects unsupported or ambiguous workflows. A deterministic run reads current data and asks for each native read permission. The dashboard includes a trace inspector, compiler studio, local workflow library, runner and benchmark reports.

| Reviewed family | Demonstration | Limit |
| --- | --- | --- |
| Tidewhistle Guesthouse | Search availability and optionally quote a selected room | No extras or automated booking |
| Harbor Tours | Find departures and select by price | No guarantee of children's age eligibility or reservation |
| Little Oven Pizza | Select the lowest-priced menu item | No cart edits or order submission |

The included Guesthouse recordings use scripted model replies and real demo receipts. The Pizza training menus are synthetic. A demo can run without a provider key. A visitor who deliberately configures live chat could incur charges. Use synthetic visitor information. The three starter websites model fictional businesses.

### Evidence

The [original regression](../benchmarks/results/fixture-120-2026-12-30.json) and [matched comparison](../benchmarks/results/comparison-120-2026-12-30.json) cover synthetic cases. AgentJIT completed 40 of 100 applicable runtime tasks, correctly rejected 60 at runtime and rejected 10 ambiguous compilations. Ten other cases were outside the comparison. The [methodology and denominators](FINAL_VALIDATION.md#matched-deterministic-comparison) distinguish correctness from completion. The [Chrome snapshot](../dashboard/data/snapshot.json) is a separate Guesthouse run. These measurements should stay attached to their original datasets and environments.

**Live-model evaluation is pending.** Scripted smoke reports, fixtures, dry runs and imported reports are insufficient to establish a model speedup, quality, costs or break-even point. A separate request, model, prices, provider access and approved budget are required for [live evaluation](LIVE_EVALUATION_V3.md). Keep credentials and report exports out of the hosting roots.

## Hosting change, 2027-01-01

The hosting target is now Vercel, with one project per site. The Firebase configuration and emulator check were removed. `npm run deploy:check-vercel` replaces the emulator check. It builds each site with the pinned Vercel CLI and compares the published files and compiled headers with the release. The rehearsal below records the earlier Firebase candidate and is kept as history.

## Local release rehearsal, 2026-12-31

The release candidate was checked with Node 24.19.0, Chrome 159 and the pinned starter. The selected sample origins were `agentjit-guesthouse.web.app`, `agentjit-tours.web.app` and `agentjit-pizza.web.app` over simulated HTTPS. The build contained 226 public files totaling 11,503,451 bytes. Actual site IDs require owner approval and availability.

| Check | Observed outcome |
| --- | --- |
| Production build and TypeScript | Passed |
| Unit and browser tests | 46 unit tests and 20 Chrome tests passed |
| Prepared dashboard rehearsal | All three workflows passed with zero model calls. Both partner frames honored denial and subsequent approval. |
| Firebase CLI 16.0.1 local Hosting emulator | 51 responses matched the release files, MIME types and header rules after adding an explicit dot-directory rule. |
| Pinned official Stage 1 checker | All three local sites passed with scripted calls. Local HTTP S2 and Harbor Tours P4 remain visible. |
| Public release | Pending authorization, DNS, TLS, served content checks and public scripted conformance |

The emulator served real loopback HTTP responses. Chrome separately used intercepted HTTPS origins to test the packaged runtime. Neither test established ownership or availability of any public hostname. See the [commands and rollback procedure](DEPLOYMENT.md).

## Ownership and license decision

At the audit, GitHub identified `CapedCrusader77` as the private repository owner and authenticated admin. The configured Git author is Gokul A. GitHub associates both commits by this author with the owner account. In the ten commits through `5300704`, seven including the current tip are attributed to Nithinraj P (`Nithinraj070`), two to Gokul A (`CapedCrusader77`) and one to Amrrish Roshan (`amrrish27`). GitHub is the committer on two web edits. These are different contributor identities. Repository ownership alone does not establish authorship of their changes. Confirm credits and permission to distribute contributions with the contributors. Preserve the existing history.

There is no root license. The owner should choose the terms and confirm the rights holders before publication. Options for original AgentJIT code include the following.

- [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0) is the recommended option for consistency with the pinned starter. It includes an explicit contributor patent grant and notice and modification conditions.
- [MIT](https://choosealicense.com/licenses/mit/) is a short permissive alternative with a copyright and permission notice. It lacks a comparable express patent grant.

See [GitHub's licensing guidance](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/licensing-a-repository). Neither option has been applied. After approval, add the selected full license and appropriate attribution, then check the release archives and public assets. Keep the starter's [Apache-2.0 license](https://github.com/cognizant-ai-labs/agentic-web/blob/7d00d2bb923befe3646601a513a8fcd0c816bb74/LICENSE), runtime license, upstream font notices and dependency notices separate. The build emits `THIRD-PARTY.txt` for each site. Review these generated files before distributing.

## Release gates

The [Harbor Tours P4 investigation](SPEC_COMPLIANCE.md#harbor-tours-release-investigation) documents why the official name-based warning remains, what the generic probes could not demonstrate, and how native review was checked separately.

- Confirm attribution and distribution terms. Approve three Vercel projects and their final domains. Public static assets include readable JavaScript, network definitions and bundled example evidence even when GitHub stays private.
- Check the pinned checkout, local tests, deployment verification and the current Harbor Tours finding. Keep the official findings attached to the release record.
- After explicit authorization, publish all three roots, verify the actual HTTPS responses and run the official scripted checker. Record URLs, release commit, Vercel deployment URLs, time, results and any remaining warnings. Rehearse the demonstration from a fresh profile.
- Only then decide whether to publish release notes or a tag. Repository visibility and billable provider tests are separate decisions.
