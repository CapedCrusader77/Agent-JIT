import { spawn } from "node:child_process";
import { once } from "node:events";

export default async function setup() {
  const child = spawn(process.execPath, ["scripts/test-server.mjs"], {
    stdio: ["ignore", "ignore", "pipe", "ipc"], windowsHide: true,
  });
  let errors = "";
  child.stderr.on("data", chunk => { errors = (errors + chunk).slice(-4000); });
  const ready = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { child.kill(); reject(new Error("Test server startup timed out")); }, 60000);
    child.once("message", value => { clearTimeout(timer); resolve(value); });
    child.once("exit", code => { clearTimeout(timer); reject(new Error("Test server exited " + code + ": " + errors)); });
    child.once("error", error => { clearTimeout(timer); reject(error); });
  });
  if (ready !== "ready") throw new Error("Unexpected test server response");
  return async () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const stopped = once(child, "exit");
    child.kill();
    await stopped;
  };
}
