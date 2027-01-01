// firebase emulators:exec starts us inside dist/deployment.
import { resolve } from "node:path";
process.chdir(resolve(import.meta.dirname, ".."));
const { verifyHosting } = await import("./verify-hosting.mjs");
await verifyHosting(true);
