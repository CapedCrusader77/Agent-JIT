import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import type { Host } from "../dashboard/model";

async function openLab(page: Page) {
  await page.goto("/dashboard/#lab");
  await expect(page.getByText("Runtime connected")).toBeAttached({ timeout: 15000 });
  await page.getByLabel("Sample size").selectOption("6");
}

test("compare real benchmark sessions by stay, swap, export and restore the reference", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await openLab(page);
  const run = page.getByRole("button", { name: "Run benchmark" });
  const compare = page.getByRole("button", { name: "Compare sessions" });
  await expect(compare).toBeDisabled();
  await run.click();
  await expect(page.getByText("6/6 checks passed")).toBeVisible();
  await page.getByLabel("Sample size").selectOption("12");
  await run.click();
  await expect(page.getByText("12/12 checks passed")).toBeVisible();
  await compare.click();
  const dialog = page.getByRole("dialog", { name: "Compare sessions" });
  await expect(dialog).toContainText("6 matched · 0 only in A · 6 only in B");
  const metrics = dialog.getByRole("table", { name: "Session metrics" });
  const counts = metrics.getByRole("row").filter({ hasText: "Executions" }).getByRole("cell");
  await expect(counts).toHaveText(["Executions", "6", "12", "+6"]);
  await expect(dialog.getByLabel("Session A", { exact: true }).locator('option[value="2"]')).toBeDisabled();
  await dialog.getByRole("button", { name: "Matched only" }).click();
  await expect(counts).toHaveText(["Executions", "6", "6", "0"]);
  await dialog.getByRole("button", { name: "Swap sessions" }).click();
  await expect(dialog).toContainText("6 matched · 6 only in A · 0 only in B");
  await dialog.getByText("Both passed").first().click();
  await expect(dialog.getByRole("heading", { name: "Check passed", exact: true })).toHaveCount(2);
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  const file = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Export session comparison" }).click();
  const data = JSON.parse(await readFile(await (await file).path(), "utf8"));
  expect(data.sessionA.rows).toHaveLength(12);
  expect(data.sessionB.rows).toHaveLength(6);
  expect(data.difference.matches).toHaveLength(6);
  expect(data.difference.matches[0].deltaMs).toBe(
    data.sessionB.rows[0].report.durationMs - data.sessionA.rows[0].report.durationMs,
  );
  await dialog.getByLabel("Session A", { exact: true }).selectOption("0");
  await expect(dialog).toContainText("reference was measured separately");
  await page.keyboard.press("Escape");
  await page.getByLabel("Benchmark session").selectOption("0");
  await expect(page.getByText("36/36 checks passed")).toBeVisible();
  await page.getByLabel("Filter benchmark checks").selectOption("guards");
  await expect(page.locator(".history tbody tr")).toHaveCount(4);
  await page.getByRole("button", { name: /Case 7 · .*Passed · EMPTY/ }).click();
  await expect(page.getByRole("dialog", { name: "Execution details" })).toContainText("blocked · EMPTY");
  await page.keyboard.press("Escape");
  await page.getByText("Inspect failed fixture checks").click();
  await page
    .getByRole("combobox", { name: "Failed fixture" })
    .selectOption({ label: "Parameterized replay · AGJ-011 · changed inventory" });
  await expect(page.locator(".fixture-failures .check-result")).toContainText("garden · 12,110 cents");
  await expect(page.locator(".fixture-failures .check-result")).toContainText("SCHEMA_REJECTED");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

// Faults are scoped to this browser context. Every unaffected read uses the real site.
async function fault(page: Page, mode: "price" | "disconnect" | "wait") {
  await page.evaluate((mode) => {
    const frame = document.querySelector<HTMLIFrameElement>('iframe[title="Tidewhistle Guesthouse"]')!;
    const host = (frame.contentWindow as Window & { agentjitHost: Host }).agentjitHost;
    const measure = host.measure;
    let calls = 0;
    host.measure = async (...args) => {
      if (++calls !== 2) return measure(...args);
      host.measure = measure;
      if (mode === "disconnect") throw new Error("Test disconnect");
      if (mode === "wait") {
        const signal = args[2]!;
        return new Promise((_, reject) =>
          signal.addEventListener("abort", () => reject(signal.reason), { once: true }),
        );
      }
      const data = await measure(...args);
      const output = data.report.output!;
      if (!output.result.ok || !("totalCents" in output.result)) throw new Error("Expected quote");
      output.result.totalCents += 1;
      return { ...data, correct: false };
    };
  }, mode);
}

test("explain a failed quote and recheck only its input in a fresh session", async ({ page }) => {
  await openLab(page);
  await fault(page, "price");
  await page.getByRole("button", { name: "Run benchmark" }).click();
  await expect(page.getByText("5/6 checks passed")).toBeVisible();
  const failed = page.locator(".failures");
  await expect(failed).toContainText("Price mismatch");
  await expect(failed).toContainText("Last workflow step");
  await failed.getByRole("button", { name: "Inspect execution" }).click();
  const details = page.getByRole("dialog", { name: "Execution details" });
  await expect(details.getByText("Price mismatch")).toBeVisible();
  await expect(details.getByRole("button", { name: "Review rerun" })).toBeEnabled();
  await page.keyboard.press("Escape");
  await page.getByLabel("Filter benchmark checks").selectOption("failed");
  await expect(page.locator(".history tbody tr")).toHaveCount(1);
  await page.getByRole("button", { name: "Recheck failed" }).click();
  await expect(page.getByText("1/1 checks passed")).toBeVisible();
  await page.getByRole("button", { name: "Compare sessions" }).click();
  const dialog = page.getByRole("dialog", { name: "Compare sessions" });
  await expect(dialog).toContainText("1 matched · 5 only in A · 0 only in B");
  await dialog.getByText("Recovered").click();
  await expect(dialog.getByText("Price mismatch")).toBeVisible();
  await dialog.getByRole("button", { name: "Swap sessions" }).click();
  await expect(dialog.getByText("Regressed")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByLabel("Benchmark session").selectOption("1");
  await expect(page.getByText("5/6 checks passed")).toBeVisible();
});

test("keep partial reports and distinguish interrupted from stopped sessions", async ({ page }) => {
  await openLab(page);
  await fault(page, "disconnect");
  const run = page.getByRole("button", { name: "Run benchmark" });
  await run.click();
  await expect(page.getByRole("alert")).toContainText("interrupted at case 2");
  await expect(page.getByText("1/1 checks passed")).toBeVisible();
  await fault(page, "wait");
  await run.click();
  await expect(page.getByText("1/6 measured", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Stop benchmark" }).click();
  await expect(page.getByText("Stopped after 1 of 6 reports.", { exact: false })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.getByRole("button", { name: "Compare sessions" }).click();
  await expect(page.getByRole("dialog", { name: "Compare sessions" })).toContainText("Partial sessions");
  await page.keyboard.press("Escape");
  await page.getByLabel("Benchmark session").selectOption("1");
  await expect(page.getByRole("alert")).toContainText("interrupted at case 2");
});
