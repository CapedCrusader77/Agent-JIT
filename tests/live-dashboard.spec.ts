import { test, expect } from "@playwright/test";

test("Benchmark Lab validates imported evaluation reports and labels scripted data", async ({page}) => {
  await page.goto("/dashboard/");
  await page.getByRole("button",{name:"Benchmark lab"}).click();
  await expect(page.getByText(/No live measurements loaded/)).toBeVisible();
  const input = page.locator('input[type="file"]').last();
  await input.setInputFiles({name:"bad.json",mimeType:"application/json",buffer:Buffer.from('{"version":1}')});
  await expect(page.getByRole("alert")).toContainText("Invalid evaluation report");
  const report = {version:1,datasetVersion:"live-matched/v1",harnessVersion:"3.0",source:"test",state:"partial",
    startedAt:new Date().toISOString(),commit:null,providerOrigin:null,model:null,pricing:null,
    config:{maxTasks:2,maxRequests:2,maxUsd:null,maxOutputTokens:512},environment:{node:"v22",platform:"test"},
    overhead:[],rows:[]};
  await input.setInputFiles({name:"test.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(report))});
  await expect(page.getByText(/Scripted test · partial/)).toBeVisible();
  await page.getByRole("button",{name:"Clear report"}).click();
  await expect(page.getByText(/No live measurements loaded/)).toBeVisible();
});
