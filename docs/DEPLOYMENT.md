# Deployment preparation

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

The output contains `dist/deployment/guesthouse`, `dist/deployment/tours`, `dist/deployment/pizza`, and three nginx configuration templates. Each site is served at its origin root. The guesthouse includes the dashboard and all three sites include the schema API and their native permission bridge. Rebuild when origins change. Source files in the pinned starter remain untouched.

The generated nginx templates specify the root, certificate paths, public metadata CORS headers and worker policy. Adjust certificate paths and document roots for your host. Public manifests and network files allow cross-origin discovery. The upstream runtime retains its closed peer policy and visitor consent for peer calls. Serve JavaScript modules with a JavaScript MIME type and preserve the worker CSP. Review the upstream BYOK settings and use a spending-limited provider key if enabling live chat.

## Verification scope

`npm run deploy:verify` opens the prepared sites at their configured HTTPS origins using intercepted local files. It checks native guesthouse, Tours and Pizza reads, a denied permission, and peer consent using a scripted model. It simulates the generated public metadata headers. Chrome must be installed.

After deploying to infrastructure you control, verify DNS and TLS, install and validate the nginx configuration, and run the official conformance checker against each actual HTTPS URL. Verify browser asset loading, peer consent, and native review on the real hosts. A real provider run needs separate authorization. Public hosting and live provider behavior remain unverified here.
