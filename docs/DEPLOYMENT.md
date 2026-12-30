# Deployment preparation

The local demo continues to use configurable loopback origins. Set `AGENTJIT_GUESTHOUSE_ORIGIN` and `AGENTJIT_TOURS_ORIGIN` before both the build and local server when changing them. The local server accepts HTTP on its designated loopback hosts.

## Prepare HTTPS sites

Choose two distinct public HTTPS origins with no path. For example, in PowerShell:

```powershell
$env:AGENTJIT_GUESTHOUSE_ORIGIN = "https://guesthouse.example.com"
$env:AGENTJIT_TOURS_ORIGIN = "https://tours.example.com"
npm run deploy:prepare
npm run deploy:verify
```

If a third Little Oven Pizza site is available, set `AGENTJIT_PIZZA_ORIGIN` to its HTTPS origin before preparation. Otherwise its peer entries are removed from the generated manifests, networks and bridge allowlists, and its sample HTML links are rendered as text. The command does not deploy any site.

The output contains `dist/deployment/guesthouse`, `dist/deployment/tours`, and two nginx configuration templates. Each site is served at its origin root. The guesthouse includes the dashboard and both sites include the schema API. Rebuild when origins change. Source files in the pinned starter remain untouched.

The generated nginx templates specify the root, certificate paths, public metadata CORS headers and worker policy. Adjust certificate paths and document roots for your host. Public manifests and network files allow cross-origin discovery. The upstream runtime retains its closed peer policy and visitor consent for peer calls. Serve JavaScript modules with a JavaScript MIME type and preserve the worker CSP. Review the upstream BYOK settings and use a spending-limited provider key if enabling live chat.

## Verification scope

`npm run deploy:verify` opens the prepared sites at their configured HTTPS origins using intercepted local files. It checks native guesthouse and Tours reads, a denied permission, and a peer call declined and then approved using a scripted model. It simulates the generated public metadata headers. Chrome must be installed.

After deploying to infrastructure you control, verify DNS and TLS, install and validate the nginx configuration, and run the official conformance checker against each actual HTTPS URL. Verify browser asset loading, peer consent, and native review on the real hosts. A real provider run needs separate authorization. Public hosting and live provider behavior remain unverified here.
