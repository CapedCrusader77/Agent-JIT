import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { resolve, extname } from "node:path";

test.beforeAll(() => {
  execFileSync(process.execPath, ["scripts/build-public-demo.mjs"], { stdio: "pipe" });
});

test("public playground compiles each family and enforces permission and selection", async ({ page }) => {
  const mime: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json" };
  const requests: string[] = [];
  await page.route("https://playground.example.test/**", async route => {
    const path = new URL(route.request().url()).pathname.replace(/^\/Agent-JIT\//, "");
    requests.push(path);
    if (!["index.html", "main.js", "style.css", "training.json"].includes(path)) return route.abort();
    return route.fulfill({ body: await readFile(resolve("dist/public-demo", path)), contentType: mime[extname(path)] });
  });
  await page.goto("https://playground.example.test/Agent-JIT/index.html");
  for (const family of ["guesthouse", "tours", "pizza"]) {
    await page.getByLabel("Workflow family").selectOption(family);
    await page.getByRole("button", { name: "Compile examples" }).click();
    await expect(page.locator("#compile-status")).toContainText("Compiled from");
    await page.getByRole("button", { name: "Run workflow" }).click();
    await page.getByRole("button", { name: "Decline" }).click();
    await expect(page.locator("#run-status")).toContainText("Permission declined");
    await page.getByRole("button", { name: "Run workflow" }).click();
    await page.getByRole("button", { name: "Allow read" }).click();
    if (family === "guesthouse") await page.getByRole("button", { name: "Allow read" }).click();
    await expect(page.locator("#run-status")).toContainText("0 model calls");
    await page.getByLabel("Data scenario").selectOption("tie");
    await page.getByRole("button", { name: "Run workflow" }).click();
    await page.getByRole("button", { name: "Allow read" }).click();
    await expect(page.locator("#run-status")).toContainText("Ambiguous selection");
    await page.getByLabel("Data scenario").selectOption("changed");
  }
  expect(requests.every(path => ["index.html", "main.js", "style.css", "training.json"].includes(path))).toBeTruthy();
});
