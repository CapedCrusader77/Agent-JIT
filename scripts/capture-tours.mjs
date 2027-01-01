// Refresh the Studio's read-only Harbor Tours teaching set against npm run demo.
// Only the projected departure receipts and price-based labels are retained.
import { chromium } from "@playwright/test";
import { writeFile } from "node:fs/promises";

const origin = "http://localhost:8081";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({ serviceWorkers: "block", timezoneId: "UTC" });
  await page.route("**/*", (route) => {
    const req = route.request();
    return new URL(req.url()).origin === origin && req.method() === "GET" ? route.continue() : route.abort();
  });
  await page.goto(origin + "/");
  await page.waitForFunction(() => window.__nsweb?.engine?.top);
  const examples = await page.evaluate(async (origin) => {
    const { executeSchemaProgram, compileProgram, demoCatalog } = await import("/agentjit-schema.js");
    const tool = "website_find_departures";
    const read = {
      version: 2,
      steps: [
        {
          op: "call",
          tool,
          args: {
            date: { source: "input", path: ["date"] },
            adults: { source: "input", path: ["adults"] },
            children: { source: "constant", value: 0 },
            under4s: { source: "constant", value: 0 },
          },
        },
      ],
      output: { kind: "call", index: 0 },
    };
    const base = new Date();
    base.setUTCDate(base.getUTCDate() + 14);
    const rows = [];
    for (const [weekday, adults] of [
      [2, 2],
      [3, 3],
      [5, 1],
      [0, 4],
      [4, 2],
      [6, 3],
    ]) {
      const day = new Date(base);
      day.setUTCDate(day.getUTCDate() + ((weekday - day.getUTCDay() + 7) % 7));
      const input = { date: day.toISOString().slice(0, 10), adults };
      const result = await executeSchemaProgram(
        read,
        input,
        window.__nsweb.engine,
        async (requested, site) => requested === tool && site === origin && location.origin === origin,
      );
      const sorted = [...result.departures].sort((a, b) => a.priceCents - b.priceCents);
      if (
        !sorted.length ||
        sorted.some((row) => row.priceCents === sorted[0].priceCents && row.tourId !== sorted[0].tourId)
      )
        throw new Error("No unique cheapest tour for " + input.date);
      const args = { ...input, children: 0, under4s: 0 };
      rows.push({
        id: "harbor-" + input.date,
        status: "ok",
        input,
        consent: [],
        calls: [{ tool, args, result }],
        output: sorted[0].tourId,
      });
    }
    await compileProgram(rows.slice(0, 4), rows.slice(4), demoCatalog);
    return rows;
  }, origin);
  await writeFile(
    new URL("../dashboard/data/tours.json", import.meta.url),
    JSON.stringify(examples, null, 2) + "\n",
  );
  console.log("Validated", examples.length, "Harbor Tours examples from the local site.");
} finally {
  await browser.close();
}
