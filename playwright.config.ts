import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.spec.ts",
  use: { channel: "chrome", baseURL: "http://127.0.0.1:8080" },
  webServer: { command: "npm run demo", url: "http://127.0.0.1:8080/agentjit.js" },
});
