# Deployment runbook

## Hosting decision

Use **Firebase Hosting on Spark**, with three dedicated sites in one owner-controlled project. [Multisite Hosting](https://firebase.google.com/docs/hosting/multisites) provides separate HTTPS origins and lets the CLI deploy selected targets. [Hosting configuration](https://firebase.google.com/docs/hosting/full-config) supports the header rules and literal HTML paths used by the bridges. No GitHub integration, server functions, database or billing account is needed for this plan. Keep the project off Blaze. [No-cost quotas](https://firebase.google.com/docs/hosting/usage-quotas-pricing) are shared across sites, including storage for retained releases. Monitor usage because service can stop when a limit is reached.

Three independent origins are essential. A single repository subpath does not provide the required isolation. Cloudflare Pages also supports direct uploads, but its [default HTML redirects](https://developers.cloudflare.com/pages/configuration/serving-pages/) add an unnecessary difference for the pinned bridge URL. Firebase also avoids granting any new source repository access.

| Hosting target and directory | Example URL, availability unknown | Required integration |
| --- | --- | --- |
| `guesthouse` | `https://agentjit-guesthouse.web.app/` | Guesthouse, `/agentjit.js` and same-origin `/dashboard/` with split chunks and fonts |
| `tours` | `https://agentjit-tours.web.app/` | Harbor Tours, `/agentjit-tours.js`, dashboard frame approval and bridge windows |
| `pizza` | `https://agentjit-pizza.web.app/` | Pizza, `/agentjit-pizza.js`, dashboard frame approval and bridge windows |

The sample names are for local rehearsal only. No availability check or registration is implied. Each site uses HTTPS on port 443 with its own root and valid certificate. Always use the canonical configured URLs, including when a provider offers aliases. The guesthouse frame exposes an in-page API to its dashboard. The other frames check message origin and window identity. Enabling a fourth dashboard origin would break this trust model.

### Hosting contract

- Serve `/agent-manifest.json`, `/agent-mcp.json`, `/links.json`, `/.well-known/nsdeploy.json`, `/.well-known/nsdeploy-agent.json` and the named `/*.network.json` as JSON with `Access-Control-Allow-Origin: *`. Only these public descriptors need discovery CORS. Keep both dotfiles. The static MCP descriptor intentionally reports no public facade.
- Each site hosts `/site.js`, `/site-actions.js`, `/agentjit-schema.js`, its local runtime, `/bridge/action-bridge.html`, bridge manifest and action modules. Serve JavaScript with a JavaScript MIME type. Keep exact paths, directory indexes and ordinary 404s. Avoid catch-all rewrites, login walls, service-worker interception and blanket cross-origin isolation.
- Set `Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'` on `/runtime/sandbox-worker.js`. The generated Firebase rules add `nosniff`, revalidation and a referrer policy. Native pages and bridges allow framing by the configured sites. The dashboard cannot be framed. Avoid global `X-Frame-Options` or opener restrictions that break partner reviews.
- Keep the closed peer policy, exact peer URLs, visitor approval, dashboard read grants, native review windows and fallback checks. Never ship a provider secret. Starter chat is visitor-configured and can cost money. Use fictional data only.

## Public compiler playground

The GitHub Pages workflow publishes a browser playground from `dist/public-demo`. It runs the actual schema compiler against reviewed synthetic examples and fresh local fixture data. Visitors can inspect the inferred program, grant or decline each read, and test ties or empty inventory. It makes no model requests and does not connect to the native demonstration sites. The full native integration requires the three origins described below.

Build it locally with `npm run build:public-demo`. Serve `dist/public-demo` from any static HTTP server. To publish, enable GitHub Actions as the Pages source and run the `Publish compiler playground` workflow from `main`. The workflow is manual so forks can choose when to publish. Pages publishes the generated browser assets and training fixtures.

The local demo continues to use configurable loopback origins. Set `AGENTJIT_GUESTHOUSE_ORIGIN`, `AGENTJIT_TOURS_ORIGIN` and `AGENTJIT_PIZZA_ORIGIN` before both the build and local server when changing them. The local server accepts HTTP on its designated loopback hosts.

## Prepare HTTPS sites

Choose three distinct public HTTPS origins with no path. AgentJIT, Guesthouse, Harbor Tours and Little Oven Pizza are served across these origins, with AgentJIT's dashboard under the Guesthouse origin. For example, in PowerShell:

```powershell
$env:AGENTJIT_GUESTHOUSE_ORIGIN = "https://guesthouse.example.com"
$env:AGENTJIT_TOURS_ORIGIN = "https://tours.example.com"
$env:AGENTJIT_PIZZA_ORIGIN = "https://pizza.example.com"
npm run deploy:prepare
npm run deploy:verify
```

All three origins must be distinct. The command does not deploy any site.

Preparation recreates `dist/deployment/` and writes `firebase.json`, `origins.json`, three public directories, isolated build intermediates and nginx templates. It also emits third-party notices. Rebuild whenever origins change. Only the three site directories are public. Never upload the repository, staging parent, build intermediates or test reports. Archive a verified build outside that directory before preparing another. Source files in the pinned starter remain untouched.

The generated nginx templates specify the root, certificate paths, public metadata CORS headers and worker policy. Adjust certificate paths and document roots for your host. Public manifests and network files allow cross-origin discovery. The upstream runtime retains its closed peer policy and visitor consent for peer calls. Serve JavaScript modules with a JavaScript MIME type and preserve the worker CSP. Review the upstream BYOK settings and use a spending-limited provider key if enabling live chat.

## Verification scope

`npm run deploy:verify` reads the generated Firebase rules and intercepts Chrome requests locally. It validates manifests, bridge paths, native reads, permission decisions and the actual dashboard. The partner consent scenario uses a scripted provider. This verifies the prepared files and expected headers. Firebase's serving behavior, DNS, TLS, domain ownership and public conformance still require the live checks below.

### Local Firebase response test

After preparation, run the [Hosting emulator](https://firebase.google.com/docs/hosting/test-preview-deploy) from PowerShell with a demo project ID. Use Node 24 for the pinned CLI. This step requires no Firebase login. The generated emulator configuration uses the same public directories and header rules, with local site identifiers instead of deploy targets. Keep ports 15500, 15505 and 15506 free.

```powershell
Push-Location dist/deployment
try {
  npm exec --yes --package=firebase-tools@16.0.1 -- firebase emulators:exec --only hosting --config firebase.emulator.json --project demo-agentjit "node ../../scripts/check-emulator.mjs"
  if ($LASTEXITCODE) { throw "Hosting emulator checks failed" }
} finally { Pop-Location }
```

The check compares 51 actual loopback HTTP responses with the prepared bytes, MIME types and headers. Firebase's `**` pattern skips dot directories in this emulator, so the deployment includes an explicit `/.well-known/**` rule. Keep the checking script and the generated emulator configuration outside the public directories. A subsequent public check is still required.

## Authorized publication only

**Stop here until the owner approves public static hosting, the release contents, the three IDs and the distribution terms.** The steps below create public sites and publish files. Use a dedicated Spark project with no existing content to overwrite. Do not link a billing account. From the repository root, after [local setup](../README.md#run-locally), install the [Firebase CLI](https://firebase.google.com/docs/cli) and authenticate in the owner's environment. Replace the project and site IDs in this example with confirmed globally unique IDs. These commands assume three new sites. If reusing the project's empty default site, use its project ID for that target and skip its create command.

```powershell
npm install -g firebase-tools@16.0.1
firebase login
firebase projects:list
$project = "replace-with-owner-project-id"
$guest = "agentjit-guesthouse"
$tours = "agentjit-tours"
$pizza = "agentjit-pizza"
firebase hosting:sites:list --project $project
foreach ($site in @($guest, $tours, $pizza)) {
  firebase hosting:sites:create $site --project $project
  if ($LASTEXITCODE) { throw "Check site ownership and availability" }
}
$env:AGENTJIT_GUESTHOUSE_ORIGIN = "https://$guest.web.app"
$env:AGENTJIT_TOURS_ORIGIN = "https://$tours.web.app"
$env:AGENTJIT_PIZZA_ORIGIN = "https://$pizza.web.app"
npm run deploy:prepare
if ($LASTEXITCODE) { throw "Preparation failed" }
npm run deploy:verify
if ($LASTEXITCODE) { throw "Verification failed" }
```

Check the three origins in `dist/deployment/origins.json` against the owner's actual sites. In the same shell, bind [deploy targets](https://firebase.google.com/docs/cli/targets) in the generated directory. Repeat these bindings after each clean preparation. The command below releases all three sites. Treat it as a coordinated release because the three updates may finish separately.

```powershell
Push-Location dist/deployment
try {
  foreach ($entry in @{guesthouse=$guest; tours=$tours; pizza=$pizza}.GetEnumerator()) {
    firebase target:apply hosting $entry.Key $entry.Value --project $project
    if ($LASTEXITCODE) { throw "Target mapping failed" }
  }
  firebase deploy --only hosting --project $project
  if ($LASTEXITCODE) { throw "Inspect each site before retrying" }
} finally { Pop-Location }
```

## After publication

Keep the same verified build and environment. The following commands contact the real URLs. Run only with permission to test those hosts. They check certificate validation and exact responses without following redirects, load Chrome, then run the pinned checker separately on each public origin with `--scripted-only` and **without** `--local-site`. No live provider request is part of these checks.

```powershell
npm run deploy:verify -- --public
if ($LASTEXITCODE) { throw "Public verification failed" }
npm run conformance -- --public
if ($LASTEXITCODE) { throw "Inspect public conformance findings" }
```

Retain all warnings. In a fresh browser open `https://<guest-site-id>.web.app/dashboard/`, exercise approvals and refusals, and inspect each native review. Keep the previous verified artifacts and release IDs. On partial publication or a consent regression, stop announcements and restore the last known good version on **each** affected site in Firebase Hosting release history. Recheck the matching builds and origins before announcing. For a first release with no prior version, take affected content offline with owner approval. See the [release checklist](RELEASE.md).
