import { chromium } from "@playwright/test";
import { build } from "esbuild";
import { readFile, writeFile } from "node:fs/promises";
import "./serve.mjs";
const bundle = await build({
  entryPoints: ["dashboard/scenarios.ts"],
  write: false,
  bundle: true,
  format: "esm",
});
const { cases } = await import(
  "data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64")
);
const program = await readFile("examples/lowest-price.workflow.json", "utf8");
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({ timezoneId: "UTC" });
  const base = "http://127.0.0.1:8080";
  const outside = [];
  await page.route("**/*", (route) => {
    const req = route.request();
    if (new URL(req.url()).origin === base && req.method() === "GET") return route.continue();
    outside.push(req.method());
    return route.abort();
  });
  await page.goto(base);
  const today = new Date().toISOString().slice(0, 10);
  const rows = await page.evaluate(
    async ({ inputs, program }) => {
      const { bridge } = await import("/agentjit.js");
      const measure = (input) => bridge.measure(program, JSON.stringify(input));
      await measure(inputs[0]);
      const rows = [];
      for (const input of inputs) rows.push({ input, ...(await measure(input)) });
      return rows;
    },
    { inputs: cases(today, 36), program },
  );
  if (outside.length || rows.some((row) => !row.correct || row.report.modelCallCount))
    throw Error("Reference checks failed");
  await writeFile(
    "dashboard/data/snapshot.json",
    JSON.stringify({ browser: browser.version(), today, rows }, null, 2),
  );
  console.log(
    rows.length,
    "measured",
    rows.filter((r) => r.report.guard).length,
    "guards",
    rows.map((r) => r.report.durationMs.toFixed(1)),
  );
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
  process.exit(process.exitCode ?? 0);
}
