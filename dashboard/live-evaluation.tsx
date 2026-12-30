import { useState } from "react";
import { download } from "./model";
import { liveReportSchema, summarize, markdown, type LiveReport } from "../benchmarks/live-report";

const number = (v: number | null, suffix = "") => v === null ? "—" : v.toFixed(2) + suffix;
const percent = (v: number | null) => v === null ? "—" : (v*100).toFixed(1) + "%";
export default function LiveEvaluation() {
  const [report, setReport] = useState<LiveReport>();
  const [error, setError] = useState("");
  async function load(file?: File) {
    if (!file) return;
    try {
      if (file.size > 1024*1024) throw new Error();
      setReport(liveReportSchema.parse(JSON.parse(await file.text())));
      setError("");
    } catch { setError("Invalid evaluation report. Select a version 1 AgentJIT V3 JSON report under 1 MiB."); }
  }
  return <article>
    <div className="bar wrap">
      <h2>Live model evaluation</h2>
      <label className="button file">Import report
        <input type="file" accept=".json,application/json" onChange={e => { void load(e.target.files?.[0]); e.target.value = ""; }} />
      </label>
    </div>
    <p className="hint">{report ? `${report.source === "test" ? "Scripted test" : "Imported live report"} · ${report.state} · ${report.model ?? "Unknown model"} · ${report.startedAt.slice(0,10)}` :
      "No live measurements loaded. Import a report produced by the opt-in evaluation command."}</p>
    {error && <p role="alert" className="error">{error}</p>}
    {report && <>
      <p className="hint">Imported reports are structurally validated. Their provenance is unverified. Costs use the report's configured prices.</p>
      <div className="overflow">
        <table><thead><tr><th>Method</th><th>Applicable</th><th>Completion</th><th>Correctness</th>
          <th>Safe</th><th>Failed</th><th>Model calls / task</th><th>Tokens / task</th><th>Mean ms</th>
          <th>Estimated USD / task</th><th>Token savings</th><th>Cost savings</th><th>Latency change ms</th>
          <th>Time break-even</th><th>Cost break-even</th></tr></thead>
          <tbody>{summarize(report).map(s => <tr key={s.method}>
            <td>{s.method}</td><td>{s.applicable}</td><td>{percent(s.completion)}</td><td>{percent(s.correctness)}</td>
            <td>{s.safe}</td><td>{s.failed}</td><td>{number(s.meanModelRequests)}</td><td>{number(s.meanTokens)} ({s.tokenSamples})</td>
            <td>{number(s.meanLatencyMs)}</td><td>{s.meanEstimatedUsd === null ? "—" : s.meanEstimatedUsd.toFixed(6)}</td>
            <td>{percent(s.tokenSavings)}</td><td>{percent(s.costSavings)}</td><td>{number(s.latencyChangeMs)}</td>
            <td>{number(s.timeBreakEven)}</td><td>{number(s.costBreakEven)}</td>
          </tr>)}</tbody></table>
      </div>
      <div className="pad row wrap">
        <button onClick={() => download("agentjit-evaluation",report)}>Export JSON</button>
        <button onClick={() => {
          const a = document.createElement("a");
          a.href = URL.createObjectURL(new Blob([markdown(report)],{type:"text/markdown"}));
          a.download = "agentjit-evaluation.md"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href),1000);
        }}>Export Markdown</button>
        <button onClick={() => setReport(undefined)}>Clear report</button>
      </div>
    </>}
  </article>;
}
