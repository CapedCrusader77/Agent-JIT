# Deployment status

## Current supported run mode

The checked-in server is for local development and testing. It serves Tidewhistle at `http://127.0.0.1:8080/`, Harbor Tours at `http://localhost:8081/`, and the dashboard under `/dashboard/`. Hostnames and ports are part of the demo origin checks. Start with:

```sh
npm ci
npm run demo
```

The demo requires the pinned Agentic Web starter under `.upstream/agentic-web`. See the setup instructions in the [README](../README.md). `npm run build` creates local static bundles; it does not configure a production host.

## Production readiness

**Status: BLOCKED.** No production host, HTTPS origin, deployment pipeline, production manifest URLs, or production cross-origin policy is configured. The runtime adapter is intentionally tied to the local Tidewhistle demo. Do not publish this server directly or describe the application as production-ready.

Before a public deployment, choose and document a host and origin, build the supported website/runtime artifacts for that origin, verify every manifest and static asset URL, configure least-privilege CORS, and run the official conformance checker against the deployed HTTPS site without local or scripted-only flags. Verify graceful operation with no model key and test model credentials only through the upstream site's supported secure configuration. Keep real credentials out of the repository and CI.

No external deployment or paid resource was created during this work.
