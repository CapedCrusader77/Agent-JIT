import { test, expect } from "@playwright/test";

test("the front page introduces AgentJIT and its walkthrough works without a key", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto("/");
  const intro = page.locator("#agentjit-intro");
  await expect(intro.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator("#welcome")).toBeVisible();
  // Follow the steps exactly as the page describes them.
  await intro.getByRole("link", { name: "Open the dashboard" }).click();
  await expect(page.getByText("Runtime connected")).toBeVisible();
  await page.getByRole("button", { name: "Compiler studio" }).click();
  await page.getByRole("button", { name: "Compile workflow" }).click();
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await page.getByLabel(/website_search_rooms/).check();
  await page.getByLabel(/website_quote_stay/).check();
  await page.getByRole("button", { name: "Run workflow", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "0 model calls" })).toContainText("totalCents");
  expect(errors).toEqual([]);
});

test("the introduction stays out of framed consoles and fits a phone", async ({ page }) => {
  await page.goto("/dashboard/");
  await expect(page.getByText("Runtime connected")).toBeVisible();
  await page.getByRole("button", { name: "Agent console" }).click();
  const frame = page.frameLocator('iframe[title="Tidewhistle Guesthouse"]');
  await expect(frame.locator("#assistant")).toBeVisible();
  await expect(frame.locator("#agentjit-intro")).toBeAttached();
  await expect(frame.locator("#agentjit-intro")).toBeHidden();

  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/");
  await expect(page.locator("#agentjit-intro").getByRole("link", { name: "Open the dashboard" })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});
