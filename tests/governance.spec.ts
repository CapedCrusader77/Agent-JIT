import { test, expect } from "@playwright/test";

test("saved workflows revalidate fresh reads and require two comparisons before promotion", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto("/dashboard/");
  await expect(page.getByText("Runtime connected")).toBeVisible();
  await page.getByRole("button", { name: "Compiler studio" }).click();
  await page.getByRole("button", { name: "Compile Guesthouse example" }).click();
  await expect(page.getByText("Validation passed")).toBeVisible();
  for (const name of ["Baseline review", "Candidate review"]) {
    await page.getByLabel("Workflow name").fill(name);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  }
  await page.getByRole("button", { name: "Workflow library" }).click();
  await page.locator("article").filter({ hasText: "Baseline review" }).getByRole("button", { name: "Open runner" }).click();
  await page.getByLabel(/website_search_rooms/).check();
  await page.getByLabel(/website_quote_stay/).check();
  await page.getByRole("button", { name: "Run workflow" }).click();
  const status = page.getByRole("status").filter({ hasText: "0 model calls" });
  await expect(status).toContainText("Workflow completed");
  const output = await status.locator("pre").first().textContent();
  expect(output).toBeTruthy();
  const panel = page.getByRole("article", { name: "Workflow governance" });
  await panel.getByLabel("Expected output JSON").fill(output!);
  await panel.getByLabel(/I approve the fresh reads/).check();
  await panel.getByRole("button", { name: "Revalidate current input" }).click();
  await expect(panel).toContainText("Review recorded");
  await expect(panel).toContainText("Last successful review · Valid");
  await panel.getByLabel("Shadow candidate").selectOption({ label: "Candidate review" });
  await panel.getByLabel(/I approve the fresh reads/).check();
  await panel.getByRole("button", { name: "Run shadow comparison" }).click();
  await expect(panel).toContainText("1 distinct comparisons");
  await page.getByLabel("nights", { exact: true }).fill("4");
  await panel.getByLabel(/I approve the fresh reads/).check();
  await panel.getByRole("button", { name: "Run shadow comparison" }).click();
  await expect(panel).toContainText("2 distinct comparisons");
  await panel.getByLabel(/I approve the compared candidate/).check();
  await panel.getByRole("button", { name: "Approve and open candidate" }).click();
  await expect(panel).toContainText("Candidate approved");
  await expect(page.locator("select option:checked").filter({ hasText: "Candidate review" })).toHaveCount(1);
  expect(errors).toEqual([]);
});
