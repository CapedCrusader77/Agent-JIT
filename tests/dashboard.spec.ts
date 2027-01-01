import { test, expect, type Page } from "@playwright/test";
import { guesthouse } from "../packages/trace-recorder/schema";
import { readFile } from "node:fs/promises";
import snapshot from "../dashboard/data/snapshot.json" with { type: "json" };

async function open(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/dashboard/");
  await expect(page.getByText("Runtime connected")).toBeAttached();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  return errors;
}
async function nav(page: Page, label: string) {
  await page.locator("nav").getByRole("button", { name: label }).click();
  await expect(page.getByRole("heading", { name: label, exact: true })).toBeVisible();
}

test("inspect, compile, save and run a program with guesthouse reads", async ({ page }) => {
  const errors = await open(page);
  await page.screenshot({ path: "test-results/overview.png", fullPage: true });
  await expect(page.locator(".metrics strong").nth(1)).toHaveText("36");
  await page.locator("tbody button").first().click();
  await expect(page.getByRole("dialog", { name: "Execution details" })).toContainText("executionId");
  await page.keyboard.press("Escape");
  await nav(page, "Trace inspector");
  await expect(page.locator("main pre").first()).toContainText("freeRooms");
  await page.locator(".span").filter({ hasText: "website_quote_stay" }).click();
  await expect(page.locator("main pre").first()).toContainText("totalCents");
  await nav(page, "Compiler studio");
  const compile = page.getByRole("button", { name: "Compile workflow" });
  await page.getByLabel("Role 4").selectOption("Skip");
  await compile.click();
  await expect(page.getByRole("alert")).toContainText("holdout");
  await page.getByLabel("Role 4").selectOption("Holdout");
  const first = page.getByLabel("Task input 1");
  const second = page.getByLabel("Task input 2");
  const original = await second.inputValue();
  await second.fill(await first.inputValue());
  await compile.click();
  await expect(page.getByRole("alert")).toContainText("duplicate");
  await second.fill(original);
  await compile.click();
  await expect(page.getByText("Validation passed")).toBeVisible();
  await expect(page.locator(".react-flow__node").first()).toBeVisible();
  await page.screenshot({ path: "test-results/studio.png", fullPage: true });
  await page.getByRole("button", { name: "JSON IR" }).click();
  await expect(page.locator("main")).toContainText("select");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await nav(page, "Workflow library");
  await page.reload();
  await page.locator("article").filter({ hasText: "Room selection" }).getByText("Open runner").click();
  await page.getByLabel("nights").fill("4");
  await page.getByLabel(/website_search_rooms/).check();
  await page.getByLabel(/website_quote_stay/).check();
  await page.getByRole("button", { name: "Run workflow", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("0 model calls");
  await expect(page.getByRole("status")).toContainText("totalCents");
  await nav(page, "Dashboard");
  await page.getByLabel("Execution source").selectOption("This session");
  await expect(page.locator(".metrics strong").nth(1)).toHaveText("1");
  expect(errors).toEqual([]);
});

test("dashboard drills into real timings, filters and exports matching history", async ({ page }) => {
  const errors = await open(page);
  await page.getByRole("button", { name: "Line chart" }).click();
  await expect(page.locator(".recharts-area-curve")).toBeVisible();
  await page.getByRole("button", { name: "Bar chart" }).click();
  await page.locator(".recharts-bar-rectangle path").first().click();
  const dialog = page.getByRole("dialog", { name: "Execution details" });
  await expect(dialog).toContainText("Task input");
  await expect(dialog.locator(".execution-id")).toHaveText(snapshot.rows[0]!.report.executionId);
  await expect(dialog.getByRole("heading", { name: "Workflow output" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "View all" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.locator(".pager")).toContainText("11–20");
  await page.getByLabel("Filter by outcome").selectOption("guarded");
  const table = page.locator(".history tbody");
  await expect(table.locator("tr")).toHaveCount(4);
  const id = await table.locator("code").first().innerText();
  await page.getByLabel("Search executions").fill(id);
  await expect(table.locator("tr")).toHaveCount(1);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export results" }).click();
  const rows = JSON.parse(await readFile(await (await download).path(), "utf8"));
  expect(rows).toHaveLength(1);
  expect(rows[0].report.executionId.slice(0, 8)).toBe(id);
  expect(rows[0].report.guard).toBe("EMPTY");
  await page.getByLabel("Search executions").fill("nonexistent");
  await expect(page.getByRole("button", { name: "Export results" })).toBeDisabled();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(table.locator("tr")).toHaveCount(10);
  await page.getByLabel("Execution source").selectOption("This session");
  await expect(page.getByText("No timings available yet.")).toBeVisible();
  expect(errors).toEqual([]);
});

test("phone navigation reaches every section and keeps the chosen theme", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.emulateMedia({ colorScheme: "light" });
  const errors = await open(page);
  await page.getByRole("button", { name: "Dark theme" }).click();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  for (const label of [
    "Trace inspector",
    "Compiler studio",
    "Workflow runner",
    "Workflow library",
    "Benchmark lab",
    "Dashboard",
  ]) {
    const tab = page.locator("nav").getByRole("button", { name: label });
    await expect(tab).toBeInViewport({ ratio: 0.99 });
    await nav(page, label);
    await expect(tab).toHaveAttribute("aria-current", "page");
    expect(await page.evaluate(() => document.documentElement.scrollWidth), label).toBeLessThanOrEqual(360);
  }
  expect(errors).toEqual([]);
});

test("benchmark validates new results and renders on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const errors = await open(page);
  await page.screenshot({ path: "test-results/mobile.png", fullPage: true });
  await nav(page, "Benchmark lab");
  await page.getByLabel("Sample size").selectOption("12");
  await page.getByRole("button", { name: "Run benchmark" }).click();
  await expect(page.getByText("12/12 checks passed")).toBeVisible();
  await expect(
    page
      .locator("article")
      .filter({ has: page.getByRole("heading", { name: "Measured executions" }) })
      .locator("tbody tr"),
  ).toHaveCount(12);
  await expect(page.getByText("No matching model trace.", { exact: false })).toBeVisible();
  await nav(page, "Dashboard");
  await nav(page, "Benchmark lab");
  await expect(page.getByText("12/12 checks passed")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  expect(errors).toEqual([]);
});

test("runner respects native review and rejects an untrusted import", async ({ page }) => {
  const errors = await open(page);
  await nav(page, "Workflow library");
  await page.getByLabel("Import workflow").setInputFiles({
    name: "untrusted.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ version: 1, origin: "https://invalid.example", steps: [] })),
  });
  await expect(page.getByRole("alert")).toContainText("Import failed");
  await expect(page.locator("article")).toHaveCount(1);
  await nav(page, "Workflow runner");
  const site = page.frameLocator('iframe[title="Tidewhistle Guesthouse"]');
  const field = site.locator("#book-checkIn");
  const before = await field.inputValue();
  await page.getByLabel("Review filling the booking form").check();
  const start = page.getByRole("button", { name: "Run workflow", exact: true });
  await start.click();
  const review = site.locator("dialog[open]");
  await expect(review.locator("pre")).toContainText("fill_booking_form");
  await review.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("status")).toContainText("Form change declined");
  await expect(field).toHaveValue(before);
  await start.click();
  await review.getByRole("button", { name: "Confirm actions" }).click();
  await expect(page.getByRole("status")).toContainText("Booking form filled");
  await expect(page.getByRole("status")).toContainText("0 model calls");
  await expect(field).toHaveValue(await page.getByLabel("arrival").inputValue());
  expect(errors).toEqual([]);
});

test("agent console sends a recorded failed turn to the inspector", async ({ page }) => {
  const origin = guesthouse;
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/agent-manifest.json") {
      const manifest = await (await route.fetch()).json();
      manifest.llm_router = { base_url: origin + "/fixture", mock: true };
      return route.fulfill({ json: manifest });
    }
    if (url.pathname === "/fixture/chat/completions")
      return route.fulfill({ status: 500, body: "Test failure" });
    return route.continue();
  });
  const errors = await open(page);
  await nav(page, "Trace inspector");
  await page.getByRole("button", { name: "Record trace" }).click();
  const frame = page.frameLocator('iframe[title="Tidewhistle Guesthouse"]');
  await frame.getByRole("checkbox", { name: /Record AgentJIT/ }).check();
  await frame.locator("body").evaluate(async (element) => {
    const site = element.ownerDocument.defaultView as unknown as {
      __nsweb: { engine: { runTurn: (s: string) => Promise<unknown> } };
    };
    await site.__nsweb.engine.runTurn("private-test").catch(() => undefined);
  });
  await expect(page.locator("dialog.console[open]")).toContainText("Trace captured");
  await page.getByLabel("Close console").click();
  await expect(page.locator(".turn").first()).toContainText("Guesthouse");
  await expect(page.locator(".status")).toHaveText("error");
  await expect(page.locator("main pre")).not.toContainText("private-test");
  expect(errors).toEqual([]);
});
