import { spawn } from "node:child_process";
import { once } from "node:events";
import "./serve.mjs";

let failed = false;
for (const url of ["http://127.0.0.1:8080/", "http://localhost:8081/"]) {
  const checker = spawn(process.execPath, [
    ".upstream/agentic-web/conformance/check_site.mjs", url, "--local-site", "--scripted-only",
  ], { stdio: "inherit" });
  const [code] = await once(checker, "exit");
  if (code !== 0) failed = true;
}
// Both checks have exited. Close the temporary loopback servers with this process.
process.exit(failed ? 1 : 0);
