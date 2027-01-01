import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import snapshot from "../dashboard/data/snapshot.json" with { type: "json" };
import legacy from "../examples/lowest-price.workflow.json" with { type: "json" };
import { guesthouse } from "../packages/trace-recorder/schema";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
async function dashboard(page: Page) {
  await page.goto("/dashboard/");
  await expect(page.getByText("Runtime connected")).toBeAttached();
}
async function savePreset(page: Page, name: string) {
  await button(page, "Save preset").click();
  await page.getByLabel("Preset name").fill(name);
  await button(page, "Save inputs").click();
  await expect(button(page, "Load preset " + name)).toBeVisible();
}
async function session(page: Page, total: number) {
  await button(page, "Dashboard").click();
  await page.getByLabel("Execution source").selectOption("This session");
  await expect(page.locator(".metrics strong").nth(1)).toHaveText(String(total));
}
test("input presets survive reload, clear optional actions and can be removed", async ({ page }) => {
  await dashboard(page);
  await button(page, "Workflow runner").click();
  await page.getByLabel("nights").fill("5");
  await savePreset(page, "Long weekend");
  await page.reload();
  await expect(page.getByLabel("nights")).toHaveValue("3");
  const form = page.getByLabel("Review filling the booking form");
  const model = page.getByLabel("Offer model advice");
  await form.check();
  await model.check();
  await button(page, "Load preset Long weekend").click();
  await expect(page.getByLabel("nights")).toHaveValue("5");
  await expect(form).not.toBeChecked();
  await expect(model).not.toBeChecked();
  await expect(page.getByText(/Loaded preset/)).toBeVisible();
  await button(page, "Save preset").click();
  await page.getByLabel("Preset name").fill(" long WEEKEND ");
  await button(page, "Save inputs").click();
  await expect(page.getByRole("alert")).toContainText("already exists");
  await button(page, "Cancel").click();
  page.once("dialog", (dialog) => dialog.accept());
  await button(page, "Remove preset Long weekend").click();
  await expect(button(page, "Load preset Long weekend")).toHaveCount(0);
  await page.reload();
  await expect(button(page, "Save preset")).toBeEnabled();
  await expect(button(page, "Load preset Long weekend")).toHaveCount(0);
  await session(page, 0);
});

test("history reruns require an explicit start and compare fresh reports on phones", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await dashboard(page);
  await button(page, "Workflow runner").click();
  await page.getByLabel("nights").fill("4");
  await button(page, "Run workflow").click();
  await expect(page.getByRole("status")).toContainText("totalCents");
  await session(page, 1);
  await page.locator(".history tbody button").first().click();
  await button(page, "Review rerun").click();
  await expect(page.getByLabel("nights")).toHaveValue("4");
  await expect(page.getByText(/Loaded run/)).toBeVisible();
  await expect(page.getByRole("status")).toHaveCount(0);
  await page.getByLabel("nights").fill("2");
  await button(page, "Run workflow").click();
  await expect(page.getByRole("status")).toContainText("totalCents");
  await session(page, 2);
  await button(page, "Compare runs").click();
  const diff = page.getByRole("dialog", { name: "Compare runs" });
  await expect(diff.getByRole("table", { name: "Input changes" })).toContainText("nights");
  await expect(diff.getByRole("table", { name: "Output changes" })).toContainText("totalCents");
  const a = diff.getByLabel("Run A", { exact: true });
  const b = diff.getByLabel("Run B", { exact: true });
  const first = await a.inputValue(),
    second = await b.inputValue();
  expect(first).not.toBe(second);
  await button(page, "Swap runs").click();
  await expect(a).toHaveValue(second);
  await expect(b).toHaveValue(first);
  expect(await diff.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  const file = page.waitForEvent("download");
  await button(page, "Export comparison").click();
  const { runA, runB, difference } = JSON.parse(await readFile(await (await file).path(), "utf8"));
  expect(runA.report.executionId).toBe(second);
  expect(runB.report.executionId).toBe(first);
  expect(difference.inputs).toEqual([{ path: "nights", before: 2, after: 4 }]);
  expect(difference.latencyMs).toBe(runB.report.durationMs - runA.report.durationMs);
  expect(difference.modelCalls).toBe(0);
  await page.keyboard.press("Escape");
  await expect(diff).toHaveCount(0);
});

test("v2 presets and reruns drop grants and reject stale or malformed inputs", async ({ page }) => {
  await dashboard(page);
  await button(page, "Compiler studio").click();
  await button(page, "Compile workflow").click();
  await button(page, "Save").click();
  await expect(button(page, "Saved")).toBeVisible();
  await button(page, "Workflow library").click();
  await page.locator("article").filter({ hasText: "Room selection" }).getByText("Open runner").click();
  await page.getByLabel("nights").fill("4");
  await savePreset(page, "Trip");
  const grants = [page.getByLabel(/website_search_rooms/), page.getByLabel(/website_quote_stay/)];
  for (const field of grants) await field.check();
  await button(page, "Load preset Trip").click();
  for (const field of grants) await expect(field).not.toBeChecked();
  const start = button(page, "Run workflow");
  await expect(start).toBeDisabled();
  await page.getByText("Task input JSON", { exact: true }).click();
  const raw = page.getByLabel("Task input JSON");
  const good = await raw.inputValue();
  await raw.fill('{"nights": 4}');
  await button(page, "Apply input fields").click();
  await expect(page.getByRole("alert")).toContainText("Cannot load");
  await expect(grants[0]!).toBeDisabled();
  await raw.fill(good);
  await button(page, "Apply input fields").click();
  for (const field of grants) await field.check();
  await start.click();
  await expect(page.getByRole("status")).toContainText("totalCents");
  await session(page, 1);
  await page.locator("tbody button").first().click();
  await button(page, "Review rerun").click();
  await expect(page.getByLabel("nights")).toHaveValue("4");
  await expect(start).toBeDisabled();
  for (const field of grants) await expect(field).not.toBeChecked();
  await button(page, "Workflow library").click();
  page.once("dialog", (dialog) => dialog.accept());
  await button(page, "Remove").click();
  await expect(button(page, "Remove")).toHaveCount(0);
  const presetsLeft = await page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const request = indexedDB.open("agentjit-console");
        request.onsuccess = () => {
          const db = request.result;
          const count = db.transaction("presets").objectStore("presets").count();
          count.onsuccess = () => {
            db.close();
            resolve(count.result);
          };
          count.onerror = () => reject(count.error);
        };
        request.onerror = () => reject(request.error);
      }),
  );
  expect(presetsLeft).toBe(0);
  await session(page, 1);
  await page.locator("tbody button").first().click();
  await expect(button(page, "Review rerun")).toBeDisabled();
  await expect(page.getByText(/original workflow is no longer available/)).toBeVisible();
});

test("filtered comparisons distinguish missing output and let users review reference inputs", async ({
  page,
}) => {
  await dashboard(page);
  await button(page, "View all").click();
  await page.getByLabel("Filter by outcome").selectOption("guarded");
  await button(page, "Compare runs").click();
  await expect(page.getByText("Neither run returned a workflow output.")).toBeVisible();
  await expect(page.getByLabel("Run A", { exact: true }).locator("option")).toHaveCount(4);
  await button(page, "Close comparison").click();
  const row = snapshot.rows.find((r) => r.report.guard)!;
  await page.getByLabel("Search executions").fill(row.report.executionId);
  await expect(button(page, "Compare runs")).toBeDisabled();
  await page.locator("tbody button").first().click();
  await button(page, "Review rerun").click();
  await expect(page.getByLabel("arrival")).toHaveValue(row.input.arrival);
  await expect(page.getByLabel("party")).toHaveValue(String(row.input.party));
  await session(page, 0);
});

test("older workflows survive the preset upgrade and identical names remain independent", async ({
  page,
}) => {
  await page.goto("/agent-manifest.json");
  const id = await page.evaluate(
    (workflow) =>
      new Promise<string>((resolve, reject) => {
        const id = crypto.randomUUID();
        const request = indexedDB.open("agentjit-console", 1);
        request.onupgradeneeded = () => request.result.createObjectStore("programs", { keyPath: "id" });
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction("programs", "readwrite");
          tx.objectStore("programs").put({ id, name: "Lowest room price", at: Date.now(), workflow });
          tx.oncomplete = () => {
            db.close();
            resolve(id);
          };
          tx.onabort = () => reject(tx.error);
        };
      }),
    JSON.parse(JSON.stringify(legacy).replaceAll("http://127.0.0.1:8080", guesthouse)),
  );
  await dashboard(page);
  await button(page, "Workflow runner").click();
  const menu = page.getByRole("combobox", { name: "Workflow", exact: true });
  await menu.selectOption(id);
  await savePreset(page, "Legacy");
  await button(page, "Run workflow").click();
  await expect(page.getByRole("status")).toContainText("totalCents");
  await menu.selectOption("builtin");
  await expect(button(page, "Save preset")).toBeEnabled();
  await expect(button(page, "Load preset Legacy")).toHaveCount(0);
  await session(page, 1);
  await page.locator("tbody button").first().click();
  await button(page, "Review rerun").click();
  await expect(menu).toHaveValue(id);
  await expect(button(page, "Load preset Legacy")).toBeVisible();
});

test("a replaced draft cannot substitute a new program in a historical run", async ({ page }) => {
  await dashboard(page);
  await button(page, "Compiler studio").click();
  await button(page, "Compile workflow").click();
  await button(page, "Run").click();
  await page.getByLabel(/website_search_rooms/).check();
  await page.getByLabel(/website_quote_stay/).check();
  await button(page, "Run workflow").click();
  await expect(page.getByRole("status")).toContainText("totalCents");
  await button(page, "Compiler studio").click();
  await button(page, "Compile Pizza example").click();
  await expect(
    page.getByText("4 training · 2 held out · 2 structurally checked held-out calls"),
  ).toBeVisible();
  await button(page, "Run").click();
  await expect(page.getByText("This workflow takes no inputs.")).toBeVisible();
  await session(page, 1);
  await page.locator("tbody button").first().click();
  await expect(button(page, "Review rerun")).toBeDisabled();
});
