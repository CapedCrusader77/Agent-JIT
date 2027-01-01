import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { tours } from "../packages/trace-recorder/schema";
import { projectDepartures } from "../packages/schema-compiler/catalog";
import { z } from "zod";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

test("guided Tours compilation validates stored calls and runs a fresh permissioned read", async ({
  page,
}) => {
  const traffic: string[] = [];
  page.on("request", (req) => {
    if (req.method() === "POST") traffic.push(req.url());
  });
  await page.goto("/dashboard/#studio");
  await button(page, "Harbor Tours").click();
  await expect(page.getByText("Local departure reads")).toBeVisible();
  await expect(page.locator(".sample")).toHaveCount(6);
  await page.locator(".receipt summary").first().click();
  await expect(page.locator(".receipt pre").first()).toContainText("website_find_departures");
  await button(page, "Compile workflow").click();
  await expect(page.getByText("Validation passed")).toBeVisible();
  await page.getByText("Holdout results", { exact: true }).click();
  await expect(page.getByText("Calls and output matched")).toHaveCount(2);
  await expect(page.locator(".checks")).toContainText("matchedOutput");
  const file = page.waitForEvent("download");
  await button(page, "Export").click();
  const ir = JSON.parse(await readFile(await (await file).path(), "utf8"));
  expect(ir.steps[0].args.adults).toEqual({ source: "input", path: ["adults"] });
  expect(ir.steps[1]).toMatchObject({ op: "select", by: "priceCents", mode: "min" });
  await button(page, "Run").click();
  const date = await page.getByLabel("date", { exact: true }).inputValue();
  expect(date > new Date().toISOString().slice(0, 10)).toBe(true);
  const run = button(page, "Run workflow");
  await expect(run).toBeDisabled();
  const site = page.frameLocator('iframe[title="Harbor Tours"]');
  const grant = page.getByLabel(/website_find_departures/);
  await grant.check();
  await run.click();
  await site.getByRole("button", { name: "Decline read" }).click();
  await expect(page.getByRole("status")).toContainText("Permission declined");
  await expect(grant).not.toBeChecked();
  await grant.check();
  await run.click();
  await site.getByRole("button", { name: "Allow read" }).click();
  await expect(page.getByRole("status")).toContainText("0 model calls");
  await expect(page.getByRole("status")).toContainText("Workflow completed");
  const frame = page.frames().find((f) => f.url().startsWith(tours + "/"))!;
  const actual = await frame.evaluate(async (date) => {
    const source = "/js/app.js";
    const { App } = await import(source);
    return App.page.findDepartures({ date, adults: 2, children: 0, under4s: 0 });
  }, date);
  const { departures } = z
    .object({ departures: z.array(z.object({ tourId: z.string(), priceCents: z.number() })) })
    .parse(projectDepartures(actual, date));
  const winner = departures.sort((a, b) => a.priceCents - b.priceCents)[0]!;
  await expect(page.getByRole("status")).toContainText(winner.tourId);
  expect(traffic).toEqual([]);
});

test("studio locates invalid examples, preserves separate edits and resets only the active guide", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/dashboard/#studio");
  const compile = button(page, "Compile workflow");
  await compile.click();
  await expect(page.getByText("Validation passed")).toBeVisible();
  const first = page.getByLabel("Task input 1");
  await first.fill("{");
  await expect(button(page, "Run")).toHaveCount(0);
  await compile.click();
  await expect(page.getByRole("alert")).toContainText("Invalid task input JSON");
  await button(page, "Harbor Tours").click();
  const goal = page.getByLabel("Observed goal 5");
  await goal.fill('"wrong"');
  await compile.click();
  await expect(page.getByRole("alert")).toContainText("Holdout · Example 5");
  await expect(page.locator(".mismatch dd").first()).toHaveText('"wrong"');
  await expect(page.locator(".mismatch dd").last()).not.toHaveText('"wrong"');
  await button(page, "Review example 5").click();
  await expect(goal).toBeFocused();
  await expect(goal).toBeInViewport();
  await button(page, "Reset set").click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await button(page, "Compile Harbor Tours example").click();
  await expect(page.getByText("Validation passed")).toBeVisible();
  await button(page, "Little Oven Pizza").click();
  await expect(page.getByText("Synthetic menu snapshots")).toBeVisible();
  await expect(page.getByText("No input parameters")).toHaveCount(6);
  await compile.click();
  await expect(page.getByLabel("Workflow name")).toHaveValue("Cheapest pizza menu item");
  await button(page, "Tidewhistle Guesthouse").click();
  await expect(first).toHaveValue("{");
  await button(page, "Reset set").click();
  await compile.click();
  await expect(page.getByLabel("Workflow name")).toHaveValue("Room selection");
  await expect(page.getByText("Validation passed")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});
