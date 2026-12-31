// Local scripted evidence for the pinned checker's irreversible-action findings.
import { mkdir, readFile } from "node:fs/promises";
process.env.AGENTJIT_GUESTHOUSE_ORIGIN ??= "http://127.0.0.1:18080";
process.env.AGENTJIT_TOURS_ORIGIN ??= "http://localhost:8081";
await import("./build.mjs");
await import("./serve.mjs");
const { SiteCheck } = await import("../.upstream/agentic-web/conformance/site_check.mjs");
const { PageCheck } = await import("../.upstream/agentic-web/conformance/page_check.mjs");
await mkdir("test-results", { recursive: true });
const check = new SiteCheck(process.env.AGENTJIT_TOURS_ORIGIN + "/", { fetch, localHttp: true });
await check.run();
const evidenceFile = "test-results/tours-diagnostic.page.json";
await new PageCheck(check.facts(), { localSite: true, scriptedOnly: true, evidenceFile }).run();
const evidence = JSON.parse(await readFile(evidenceFile, "utf8"));
const findings = [];
for (const attempt of evidence.tries ?? []) {
  for (const visit of attempt.visits ?? []) {
    for (const call of visit.toolCalls ?? []) {
      if (/reserve_basket|cancel_reservation|remove_trip_from_basket/.test(call.tool)) findings.push({
        tool: call.tool, questions: call.questionIds?.length, result: call.result?.text,
      });
    }
  }
}
const checks = evidence.verdict?.checks ?? [];
const review = checks.find(c => c.id === "page.asks");
console.log(JSON.stringify({ evidenceFile, checks: checks.filter(c => c.id === "page.asks" ||
  c.findings.some(f => f.status === "fail")), findings }, null, 2));
if (!review) console.error("The checker never reached page.asks. Review page.runs and retry in isolation.");
process.exit(!review || checks.some(c => c.findings.some(f => f.status === "fail")) ? 1 : 0);
