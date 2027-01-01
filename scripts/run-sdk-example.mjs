import { build } from "esbuild";
await build({ entryPoints: ["examples/sdk.ts"], bundle: true, platform: "node", format: "esm", outfile: "dist/sdk-example.mjs" });
await import("../dist/sdk-example.mjs");
