import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import workflow from "../examples/lowest-price.workflow.json" with { type: "json" };
import { guesthouse } from "../packages/trace-recorder/schema";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
async function open(page: Page) {
  await page.goto("/dashboard/#library");
  await expect(button(page, "Favorite Lowest room price")).toBeEnabled({ timeout: 15000 });
}

async function load(page: Page, name: string, value: unknown) {
  await page.getByLabel("Import workflow").setInputFiles({
    name: name + ".json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(value).replaceAll("http://127.0.0.1:8080", guesthouse)),
  });
}

test("search, filters and favorites keep same-name programs independent across reloads", async ({ page }) => {
  await open(page);
  const cards = page.locator("article");
  await expect(button(page, "Compare versions")).toBeDisabled();
  await load(page, "Lowest room price", workflow);
  await expect(cards).toHaveCount(2);
  await button(page, "Filters").click();
  await page.getByLabel("Workflow source").selectOption("Saved");
  await page.getByLabel("Workflow site").selectOption("Guesthouse");
  await page.getByLabel("Search workflows").fill("   QUOTE_stay  nights");
  await expect(cards).toHaveCount(1);
  await button(page, "Favorite Lowest room price").click();
  await expect(button(page, "Favorite Lowest room price")).toHaveAttribute("aria-pressed", "true");
  await page.getByLabel("IR version").selectOption("2");
  await expect(page.getByText("No matching workflows")).toBeVisible();
  await button(page, "Clear filters").click();
  await expect(cards).toHaveCount(2);
  await page.reload();
  await button(page, "Favorites only").click();
  await expect(cards).toHaveCount(1);
  await expect(button(page, "Remove")).toBeVisible();
  await button(page, "Favorites only").click();
  await page.getByLabel("Sort workflows").selectOption("oldest");
  await expect(cards.first()).toContainText("Bundled program");
  await cards
    .first()
    .getByRole("button", { name: /Favorite/ })
    .click();
  await expect(cards.first().getByRole("button", { name: /Favorite/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  page.once("dialog", (dialog) => dialog.accept());
  await button(page, "Remove").click();
  await expect(cards).toHaveCount(1);
  await page.reload();
  await button(page, "Favorites only").click();
  await expect(cards.first()).toContainText("Bundled program");
  await expect(button(page, "Favorite Lowest room price")).toBeEnabled();
  await button(page, "Favorite Lowest room price").click();
  await expect(page.getByText("No favorites yet")).toBeVisible();
});

test("compare two same-format versions by path, swap and export their definitions on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await open(page);
  const changed = structuredClone(workflow);
  changed.steps[1]!.op = "ARG_MAX";
  await load(page, "Largest price", changed);
  await button(page, "Compare versions").click();
  const dialog = page.getByRole("dialog", { name: "Compare versions" });
  const a = dialog.getByLabel("Version A", { exact: true });
  const b = dialog.getByLabel("Version B", { exact: true });
  await expect(a).toHaveValue("builtin");
  await expect(b.locator('option[value="builtin"]')).toBeDisabled();
  await expect(dialog.getByRole("table", { name: "IR changes" }).getByRole("cell")).toHaveText([
    "steps[1].op",
    '"ARG_MIN"',
    '"ARG_MAX"',
  ]);
  await dialog.getByRole("button", { name: /Removed/ }).click();
  await expect(dialog.getByText("No fields in this category.")).toBeVisible();
  await button(page, "Swap versions").click();
  await expect(b).toHaveValue("builtin");
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  const file = page.waitForEvent("download");
  await button(page, "Export version comparison").click();
  const report = JSON.parse(await readFile(await (await file).path(), "utf8"));
  expect(report.workflowA.name).toBe("Largest price");
  expect(report.workflowB.id).toBe("builtin");
  expect(report.difference).toEqual([
    { path: "steps[1].op", before: "ARG_MAX", after: "ARG_MIN", kind: "modified" },
  ]);
  await page.keyboard.press("Escape");
  await load(page, "Copy", workflow);
  await expect(page.locator("article")).toHaveCount(3);
  await button(page, "Compare Copy").click();
  await page.getByLabel("Version A", { exact: true }).selectOption("builtin");
  await expect(page.getByText("Identical workflow definitions.")).toBeVisible();
  await button(page, "Close comparison").click();
  await button(page, "Filters").click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test("compare a compiled v2 save to the built-in program without transferring grants", async ({ page }) => {
  await open(page);
  await button(page, "Compiler studio").click();
  await button(page, "Compile workflow").click();
  await button(page, "Save").click();
  await expect(button(page, "Saved")).toBeVisible();
  await button(page, "Workflow library").click();
  await button(page, "Filters").click();
  await page.getByLabel("IR version").selectOption("2");
  await page.getByLabel("Workflow inputs").selectOption("required");
  await expect(page.locator("article.workflow-card")).toHaveCount(1);
  await button(page, "Compare versions").click();
  const dialog = page.getByRole("dialog", { name: "Compare versions" });
  await expect(dialog).toContainText("different IR formats");
  await expect(dialog.getByRole("table", { name: "IR changes" })).toContainText("output.kind");
  await dialog.getByRole("button", { name: /Added/ }).click();
  await expect(dialog.getByRole("table", { name: "IR changes" })).not.toContainText("origin");
  await button(page, "Close comparison").click();
  await button(page, "Open runner").click();
  await expect(page.getByLabel(/website_search_rooms/)).not.toBeChecked();
  await expect(button(page, "Run workflow")).toBeDisabled();
});
