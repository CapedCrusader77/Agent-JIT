import { defineConfig } from "@playwright/test";

process.env.AGENTJIT_GUESTHOUSE_ORIGIN ??= "http://127.0.0.1:18080";
process.env.AGENTJIT_TOURS_ORIGIN ??= "http://localhost:8081";

export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.spec.ts",
  use: { channel: "chrome", baseURL: process.env.AGENTJIT_GUESTHOUSE_ORIGIN },
  webServer: { command: "npm run demo", url: process.env.AGENTJIT_GUESTHOUSE_ORIGIN + "/agentjit.js" },
});
