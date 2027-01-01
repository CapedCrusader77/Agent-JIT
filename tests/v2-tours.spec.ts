import { test, expect } from "@playwright/test";
import { guesthouse, tours } from "../packages/trace-recorder/schema";
import { projectDepartures } from "../packages/schema-compiler/catalog";
import { z } from "zod";

test("Harbor native evidence reaches Studio and runs fresh, permissioned reads without a model", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  let args: Record<string, unknown> = {};
  let modelRequests = 0;
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (![guesthouse, tours].includes(url.origin)) return route.abort();
    if (url.origin === tours && url.pathname === "/agent-manifest.json") {
      const manifest = await (await route.fetch()).json();
      manifest.llm_router = { base_url: tours + "/fixture", mock: true };
      return route.fulfill({ json: manifest });
    }
    if (url.origin !== tours || url.pathname !== "/fixture/chat/completions") return route.continue();
    modelRequests++;
    const body = route.request().postDataJSON();
    const finished = body.messages.at(-1)?.role === "tool";
    const delta = finished ? { content: "Fixture complete" } : { tool_calls: [{
      index: 0, type: "function", id: "call_" + modelRequests,
      function: { name: "website_find_departures", arguments: JSON.stringify(args) },
    }] };
    const chunk = { model: "fixture", choices: [{ delta, finish_reason: finished ? "stop" : "tool_calls" }] };
    return route.fulfill({ contentType: "text/event-stream", body: "data: " + JSON.stringify(chunk) + "\n\ndata: [DONE]\n\n" });
  });
  await page.addInitScript(({ tours }) => {
    (window as any).__captured = [];
    window.addEventListener("message", e => {
      if (e.origin === tours && e.data?.kind === "agentjit-trace") (window as any).__captured.push(JSON.parse(e.data.json));
    });
  }, { tours });
  await page.goto("/dashboard/");
  await expect(page.getByText("Runtime connected")).toBeVisible();
  await page.getByRole("button", { name: "Tours console" }).click();
  const frame = page.frameLocator('iframe[title="Harbor Tours"]');
  await frame.getByRole("checkbox", { name: /Record AgentJIT/ }).check();
  const native = page.frames().find(f => f.url().startsWith(tours + "/"))!;
  expect(native).toBeTruthy();
  const nextDay = (weekday: number) => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() + 5);
    while (d.getUTCDay() !== weekday) d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString().slice(0, 10);
  };
  const dates = [2, 3, 5, 0].map(nextDay);
  for (const [i, date] of dates.entries()) {
    args = { date, adults: 2, children: 0, under4s: 0 };
    await native.evaluate(async () => {
      await (window as any).__nsweb.engine.runTurn("List departures for this party");
    });
    await expect.poll(() => page.evaluate(() => (window as any).__captured.length)).toBe(i + 1);
  }
  const traces = await page.evaluate(() => (window as any).__captured) as any[];
  expect(traces.every(t => t.status === "ok" && t.spans.some((s: any) => s.departures))).toBe(true);
  expect(traces.map(t => t.spans.filter((s: any) => s.kind === "tool").map((s: any) => s.name)))
    .toEqual(dates.map(() => ["website_find_departures"]));
  expect(traces.map(t => t.spans.filter((s: any) => s.kind === "tool").map((s: any) => s.name)))
    .toEqual(dates.map(() => ["website_find_departures"]));
  await page.getByLabel("Close Tours console").click();
  await page.getByRole("button", { name: "Compiler studio" }).click();
  await expect(page.locator(".sample")).toHaveCount(8);
  for (const sample of await page.locator(".sample").filter({ hasText: "Scripted test" }).all()) {
    await sample.locator("select").selectOption("Skip");
  }
  for (const [i, trace] of traces.entries()) {
    const sample = page.locator(".sample").filter({ hasText: trace.executionId.slice(0, 8) });
    const receipt = trace.spans.find((s: any) => s.departures).departures;
    const best = [...receipt.result.departures].sort((a: any, b: any) => a.priceCents - b.priceCents)[0];
    expect(best).toBeTruthy();
    await sample.locator("select").selectOption(i === 3 ? "Holdout" : "Training");
    await sample.locator("textarea").nth(0).fill(JSON.stringify({ date: dates[i] }));
    await sample.locator("textarea").nth(1).fill(JSON.stringify(best.tourId));
  }
  await page.getByRole("button", { name: "Compile workflow" }).click();
  await expect(page.getByText("Validation passed")).toBeVisible();
  await page.getByRole("button", { name: "Run", exact: true }).click();
  const start = page.getByRole("button", { name: "Run workflow" });
  await expect(start).toBeDisabled();
  await page.getByLabel(/website_find_departures/).check();
  await page.getByLabel("date", { exact: true }).fill(nextDay(4));
  await expect(start).toBeDisabled(); // Changing input invalidates the approval.
  await native.evaluate(async () => {
    // The guarded dispatcher uses a private registry. Observe the actual page
    // read beneath its pinned native wrapper without changing the registry.
    const modulePath = "/js/app.js";
    const { App } = await import(modulePath);
    const page = App.page;
    const find = page.findDepartures;
    (window as any).__reads = [];
    page.findDepartures = async function (...args: any[]) {
      const result = await find.apply(this, args);
      (window as any).__reads.push([{ result }]);
      return result;
    };
  });
  await page.getByLabel(/website_find_departures/).check();
  const before = modelRequests;
  await start.click();
  await frame.getByRole("button", { name: "Decline read" }).click();
  await expect(page.getByRole("status").filter({ hasText: "0 model calls" }))
    .toContainText("Permission declined", { timeout: 10_000 });
  expect(await native.evaluate(() => (window as any).__reads)).toHaveLength(0);
  await page.getByLabel(/website_find_departures/).check();
  await start.click();
  await frame.getByRole("button", { name: "Allow read" }).click();
  await expect(page.getByRole("status").filter({ hasText: "0 model calls" }))
    .toContainText("Workflow completed", { timeout: 10_000 });
  expect(modelRequests).toBe(before);
  const reads = await native.evaluate(() => (window as any).__reads);
  expect(reads).toHaveLength(1);
  const projection = z.object({ departures: z.array(z.object({ tourId: z.string(), priceCents: z.number() })) })
    .parse(projectDepartures(reads[0][0].result, nextDay(4)));
  const best = [...projection.departures].sort((a, b) => a.priceCents - b.priceCents)[0]!;
  await expect(page.getByRole("status").filter({ hasText: "0 model calls" })).toContainText(best.tourId);
  expect(errors).toEqual([]);
});
