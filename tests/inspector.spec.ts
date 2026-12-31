import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import capture from "../dashboard/data/recordings.json" with { type: "json" };
import { tours } from "../packages/trace-recorder/schema";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const first = capture.training[0]!.trace;
const second = capture.training[1]!.trace;
async function open(page: Page) {
  await page.goto("/dashboard/#traces");
  await expect(page.locator(".turn")).toHaveCount(capture.training.length + capture.heldOut.length);
}

test("trace search and filters lead to nested spans, receipt details and model usage", async ({ page }) => {
  await open(page);
  const search = page.getByLabel("Search traces");
  await search.fill(first.executionId.slice(0, 8).toUpperCase() + " QUOTE_STAY");
  await expect(page.locator(".turn")).toHaveCount(1);
  await expect(page.locator(".span")).toHaveCount(1);
  await expect(button(page, "Compare traces")).toBeDisabled();
  await expect(page.locator(".span-info")).toContainText("totalCents");
  await expect(page.locator(".span-args")).toContainText("roomId");
  await button(page, "Raw JSON").click();
  await expect(page.locator(".span-info pre")).toContainText("website_quote_stay");
  await page.locator(".span-links button").first().click();
  await expect(page.locator(".span")).toHaveCount(first.spans.length);
  await expect(page.locator(".span-info")).toContainText("Turn root");
  await page.locator(".span-links button").filter({ hasText: "model_call" }).first().click();
  await expect(page.locator(".span-args")).toContainText("Prompt tokens");
  await expect(page.locator(".span-args")).toContainText("14");
  await expect(page.locator(".trace-counts")).toContainText("42 tokens");
  await button(page, "Show matches").click();
  await expect(page.locator(".span")).toHaveCount(1);
  await button(page, "Filters").click();
  await page.getByRole("combobox", { name: "Tool", exact: true }).selectOption("website_search_rooms");
  await expect(page.getByText(/No matching traces/)).toBeVisible();
  await button(page, "Reset search").click();
  await expect(search).toHaveValue("");
  await page.getByLabel("Sort traces").selectOption("recent");
  const latest = [...capture.training, ...capture.heldOut].sort(
    (a, b) => b.trace.startedAt - a.trace.startedAt,
  )[0]!.trace;
  await expect(page.locator(".turn").first()).toContainText(latest.executionId.slice(0, 8));
  await page.getByLabel("Span type").selectOption("model_call");
  await expect(page.locator(".span")).toHaveCount(3);
  await page.getByLabel("Span status").selectOption("error");
  await expect(page.locator(".span-info")).toHaveCount(0);
  await button(page, "Clear span filters").click();
  await expect(page.locator(".span")).toHaveCount(latest.spans.length);
});

test("an imported trace is searchable by consent, source, origin and status without leaking rejected fields", async ({
  page,
}) => {
  await open(page);
  const trace = {
    ...first,
    executionId: crypto.randomUUID(),
    origin: tours,
    status: "error",
    spans: [],
    modelCallCount: 0,
    consent: [{ kind: "network", decision: "decline", atMs: 2, origin: tours }],
  };
  const upload = async (data: unknown) =>
    page.getByLabel("Import trace").setInputFiles({
      name: "trace.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(data)),
    });
  await upload({ ...trace, prompt: "not-for-inspector" });
  await expect(page.getByRole("alert")).toContainText("Import failed");
  await expect(page.locator("main")).not.toContainText("not-for-inspector");
  await upload(trace);
  await expect(page.getByText("No spans were recorded for this turn.")).toBeVisible();
  await button(page, "Filters").click();
  await page.getByLabel("Trace status").selectOption("error");
  await page.getByRole("combobox", { name: "Origin", exact: true }).selectOption(tours);
  await page
    .getByRole("combobox", { name: "Source", exact: true })
    .selectOption("Imported · provenance unverified");
  await page.getByRole("combobox", { name: "Consent", exact: true }).selectOption("decline");
  await expect(page.locator(".turn")).toHaveCount(1);
  await page.getByText("Consent decisions (1)").click();
  await expect(page.locator(".trace-decisions")).toContainText("decline");
  await button(page, "Clear filters").click();
  await button(page, "Compare traces").click();
  const diff = page.getByRole("dialog", { name: "Compare traces" });
  await expect(diff.getByRole("table", { name: "Consent changes" })).toContainText("decline");
  await expect(diff).toContainText("provenance unverified");
  await expect(diff).toContainText("Added");
});

test("trace comparison swaps reports, expands field differences and exports complete traces on a phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await open(page);
  await page.getByLabel("Search traces").fill("quote_stay");
  await button(page, "Compare traces").click();
  const dialog = page.getByRole("dialog", { name: "Compare traces" });
  const a = dialog.getByLabel("Trace A", { exact: true });
  const b = dialog.getByLabel("Trace B", { exact: true });
  await expect(a).toHaveValue(first.executionId);
  await expect(b).toHaveValue(second.executionId);
  await expect(b.locator("option:disabled")).toHaveAttribute("value", first.executionId);
  await dialog.getByLabel("Hide timing-only matches").check();
  await expect(dialog.locator(".span-pairs summary")).toHaveCount(2);
  await dialog.locator(".span-pairs summary").filter({ hasText: "website_quote_stay" }).click();
  await expect(dialog.getByRole("table", { name: "Span field changes" })).toContainText("quote.args.checkIn");
  expect(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(true);
  await button(page, "Swap traces").click();
  await expect(a).toHaveValue(second.executionId);
  await expect(b).toHaveValue(first.executionId);
  const file = page.waitForEvent("download");
  await button(page, "Export trace comparison").click();
  const report = JSON.parse(await readFile(await (await file).path(), "utf8"));
  expect(report.traceA.trace.executionId).toBe(second.executionId);
  expect(report.traceB.trace.executionId).toBe(first.executionId);
  expect(report.traceB.trace.spans).toHaveLength(first.spans.length);
  expect(report.difference.durationDeltaMs).toBe(first.durationMs - second.durationMs);
  expect(report.difference.spans).toHaveLength(first.spans.length);
  expect(report.traceA).not.toHaveProperty("input");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});
