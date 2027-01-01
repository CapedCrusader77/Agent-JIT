# Deployment runbook

## Hosting decision

Use **Vercel** with three separate projects, one for each site. Each project gets its own HTTPS origin. The sites are static files. They need no build step, server functions, database or environment variables on Vercel. Deploy either [from GitHub](#deploy-from-github) or by [uploading with the Vercel CLI](#authorized-publication-only). Both publish the same files and header rules.

Three independent origins are essential. One Vercel project with three subpaths does not provide the required isolation.

| Project and directory | Example URL, availability unknown | Required integration |
| --- | --- | --- |
| `guesthouse` | `https://agentjit-guesthouse.vercel.app/` | Guesthouse, `/agentjit.js` and same-origin `/dashboard/` with split chunks and fonts |
| `tours` | `https://agentjit-tours.vercel.app/` | Harbor Tours, `/agentjit-tours.js`, dashboard frame approval and bridge windows |
| `pizza` | `https://agentjit-pizza.vercel.app/` | Pizza, `/agentjit-pizza.js`, dashboard frame approval and bridge windows |

The sample names are for local rehearsal only. No availability check or registration is implied. Each site uses HTTPS on port 443 with its own root and valid certificate. Always use the canonical configured URLs, including when a provider offers aliases. Vercel also creates a unique URL for every deployment. Those URLs are not among the approved origins, so partner reviews and dashboard frames fail there. The guesthouse frame exposes an in-page API to its dashboard. The other frames check message origin and window identity. Enabling a fourth dashboard origin would break this trust model.

### Hosting contract

- Serve `/agent-manifest.json`, `/agent-mcp.json`, `/links.json`, `/.well-known/nsdeploy.json`, `/.well-known/nsdeploy-agent.json` and the named `/*.network.json` as JSON with `Access-Control-Allow-Origin: *`. Only these public descriptors need discovery CORS. Vercel adds `Access-Control-Allow-Origin: *` to static files by default, so the generated rules replace it with the site's own origin everywhere else. Keep both dotfiles. The static MCP descriptor intentionally reports no public facade.
- Each site hosts `/site.js`, `/site-actions.js`, `/agentjit-schema.js`, its local runtime, `/bridge/action-bridge.html`, bridge manifest and action modules. Serve JavaScript with a JavaScript MIME type. Keep exact paths, directory indexes and ordinary 404s. Avoid catch-all rewrites, login walls, service-worker interception and blanket cross-origin isolation.
- Set `Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'` on `/runtime/sandbox-worker.js`. The generated `vercel.json` files add `nosniff`, revalidation and a referrer policy. Native pages and bridges allow framing by the configured sites. The dashboard cannot be framed. Avoid global `X-Frame-Options` or opener restrictions that break partner reviews.
- Keep the closed peer policy, exact peer URLs, visitor approval, dashboard read grants, native review windows and fallback checks. Never ship a provider secret. Starter chat is visitor-configured and can cost money. Use fictional data only.

## Public compiler playground

The GitHub Pages workflow publishes a browser playground from `dist/public-demo`. It runs the actual schema compiler against reviewed synthetic examples and fresh local fixture data. Visitors can inspect the inferred program, grant or decline each read, and test ties or empty inventory. It makes no model requests and does not connect to the native demonstration sites. The full native integration requires the three origins described below.

Build it locally with `npm run build:public-demo`. Serve `dist/public-demo` from any static HTTP server. To publish, enable GitHub Actions as the Pages source and run the `Publish compiler playground` workflow from `main`. GitHub Pages needs a public repository or a paid plan. The same folder also works as a separate Vercel project: `vercel deploy --cwd dist/public-demo --project <name> --prod`. The workflow is manual so forks can choose when to publish. Pages publishes the generated browser assets and training fixtures.

The local demo continues to use configurable loopback origins. Set `AGENTJIT_GUESTHOUSE_ORIGIN`, `AGENTJIT_TOURS_ORIGIN` and `AGENTJIT_PIZZA_ORIGIN` before both the build and local server when changing them. The local server accepts HTTP on its designated loopback hosts.

## Deploy from GitHub

Three Vercel projects import this same repository. `vercel.json` at the root runs `scripts/vercel-build.mjs`, which fetches the pinned starter, builds all three sites and publishes the one named by `AGENTJIT_SITE`. Publishing needs the same owner approval as the [CLI route](#authorized-publication-only).

1. Import the repository three times with **Add New > Project**, one project for each site. Keep the framework preset **Other**, the repository root as root directory and the default build settings.
2. Note each project's production domain under **Settings > Domains**.
3. In each project, add these under **Settings > Environment Variables** for all environments. The three origins are the same in every project. Only `AGENTJIT_SITE` differs.

   | Variable | Value |
   | --- | --- |
   | `AGENTJIT_SITE` | `guesthouse`, `tours` or `pizza` |
   | `AGENTJIT_GUESTHOUSE_ORIGIN` | `https://<guesthouse-domain>` |
   | `AGENTJIT_TOURS_ORIGIN` | `https://<tours-domain>` |
   | `AGENTJIT_PIZZA_ORIGIN` | `https://<pizza-domain>` |

4. Redeploy each project, then run the checks under [After publication](#after-publication) from a checkout of the same commit.

A push to `main` redeploys all three. A production build stops if the site's origin does not match the project's domain. Previews of other branches carry the production origins, so partner calls do not work there. On the Hobby plan Vercel [blocks deployments from a private repository](https://vercel.com/docs/git) when the commit author is not the owner of the Vercel account. Commits by other contributors then need the CLI route.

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

Preparation recreates `dist/deployment/` and writes `origins.json`, a `vercel.json` in each site directory, three public directories, isolated build intermediates and nginx templates. It also emits third-party notices. Rebuild whenever origins change. Only the three site directories are public. Never upload the repository, staging parent, build intermediates or test reports. Archive a verified build outside that directory before preparing another. Source files in the pinned starter remain untouched.

The generated nginx templates specify the root, certificate paths, public metadata CORS headers and worker policy. Adjust certificate paths and document roots for your host. Public manifests and network files allow cross-origin discovery. The upstream runtime retains its closed peer policy and visitor consent for peer calls. Serve JavaScript modules with a JavaScript MIME type and preserve the worker CSP. Review the upstream BYOK settings and use a spending-limited provider key if enabling live chat.

## Verification scope

`npm run deploy:verify` reads the generated `vercel.json` rules and intercepts Chrome requests locally. It validates manifests, bridge paths, native reads, permission decisions and the actual dashboard. The partner consent scenario uses a scripted provider. This verifies the prepared files and expected headers. Vercel's serving behavior, DNS, TLS, domain ownership and public conformance still require the live checks below.

### Local Vercel build test

After preparation, run Vercel's own build on copies of the three sites. This step needs no account and deploys nothing. The first run downloads the pinned CLI.

```powershell
npm run deploy:check-vercel
```

The check confirms that Vercel would publish exactly the prepared files, including the `.well-known` directory and without `vercel.json`. It then compares the routes Vercel compiled with the expected headers for 52 paths. It does not test the live CDN. A subsequent public check is still required.

## Authorized publication only

**Stop here until the owner approves public static hosting, the release contents, the three project names and the distribution terms.** The steps below create public sites and publish files. Use three new projects with no existing content to overwrite. From the repository root, after [local setup](../README.md#run-locally), install the [Vercel CLI](https://vercel.com/docs/cli) and sign in as the owner.

```powershell
npm install -g vercel@69.12.0
vercel login
vercel project create agentjit-guesthouse
vercel project create agentjit-tours
vercel project create agentjit-pizza
```

Vercel assigns each project a `.vercel.app` domain based on its name, first come, first served. Open **Settings > Domains** in each project and use the exact production domain shown there. The origins are compiled into the files, so they must be right before you build. Add `--scope <team>` to the commands if your account has more than one team.

```powershell
$env:AGENTJIT_GUESTHOUSE_ORIGIN = "https://agentjit-guesthouse.vercel.app"
$env:AGENTJIT_TOURS_ORIGIN = "https://agentjit-tours.vercel.app"
$env:AGENTJIT_PIZZA_ORIGIN = "https://agentjit-pizza.vercel.app"
npm run deploy:prepare
if ($LASTEXITCODE) { throw "Preparation failed" }
npm run deploy:check-vercel
if ($LASTEXITCODE) { throw "Vercel build check failed" }
npm run deploy:verify
if ($LASTEXITCODE) { throw "Verification failed" }
```

Check the three origins in `dist/deployment/origins.json` against the actual project domains. In the same shell, deploy all three sites. Treat it as a coordinated release because the three updates finish separately.

```powershell
foreach ($site in "guesthouse", "tours", "pizza") {
  vercel deploy --cwd "dist/deployment/$site" --project "agentjit-$site" --prod --yes
  if ($LASTEXITCODE) { throw "Inspect each site before retrying" }
}
```

If a project has a different domain than expected, set the matching origin, then prepare, check and deploy all three again. Changing one origin changes the files of every site.

Leave [Deployment Protection](https://vercel.com/docs/deployment-protection) at Standard or off. Standard protects the unique deployment URLs and leaves production domains public. Protecting all deployments would put a login in front of visitors and the conformance checker.

## After publication

Keep the same verified build and environment. The following commands contact the real URLs. Run only with permission to test those hosts. They check certificate validation and exact responses without following redirects, load Chrome, then run the pinned checker separately on each public origin with `--scripted-only` and **without** `--local-site`. No live provider request is part of these checks.

```powershell
npm run deploy:verify -- --public
if ($LASTEXITCODE) { throw "Public verification failed" }
npm run conformance -- --public
if ($LASTEXITCODE) { throw "Inspect public conformance findings" }
```

Retain all warnings. In a fresh browser open `https://<guesthouse-domain>/dashboard/`, exercise approvals and refusals, and inspect each native review. Keep the previous verified artifacts and deployment URLs. On partial publication or a consent regression, stop announcements and restore the last known good deployment on **each** affected project with [Instant Rollback](https://vercel.com/docs/instant-rollback). Recheck the matching builds and origins before announcing. For a first release with no prior version, take affected content offline with owner approval. See the [release checklist](RELEASE.md).
