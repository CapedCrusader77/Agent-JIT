import { spawn } from "node:child_process";
import { once } from "node:events";
const published = process.argv.includes("--public");
if (published) {
  const { verifyHosting } = await import("./verify-hosting.mjs");
  await verifyHosting();
} else {
  process.env.AGENTJIT_GUESTHOUSE_ORIGIN ??= "http://127.0.0.1:18080";
  process.env.AGENTJIT_TOURS_ORIGIN ??= "http://localhost:8081";
  process.env.AGENTJIT_PIZZA_ORIGIN ??= "http://localhost:8083";
  await import("./build.mjs");
  await import("./serve.mjs");
}

let failed = false;
for (const url of [process.env.AGENTJIT_GUESTHOUSE_ORIGIN + "/", process.env.AGENTJIT_TOURS_ORIGIN + "/",
  process.env.AGENTJIT_PIZZA_ORIGIN + "/"]) {
  const checker = spawn(process.execPath, [
    ".upstream/agentic-web/conformance/check_site.mjs", new URL(url).origin + "/",
    ...(published ? [] : ["--local-site"]), "--scripted-only",
  ], { stdio: "inherit" });
  const [code] = await once(checker, "exit");
  if (code !== 0) failed = true;
}
// Both checks have exited. Close the temporary loopback servers with this process.
process.exit(failed ? 1 : 0);
