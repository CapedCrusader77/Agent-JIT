import { useState } from "react";
import { ArrowLeftRight, Download, GitCompareArrows, X } from "lucide-react";
import { clock, download, fmt, type Entry } from "./model";
import { compareRuns } from "./run-data";

export function ChangeList({
  title,
  rows,
  empty,
  subject = "Run",
}: {
  title: string;
  rows: ReturnType<typeof compareRuns>["inputs"];
  empty: string;
  subject?: "Run" | "Trace";
}) {
  return (
    <section className="differences">
      <h3>
        {title} <small>{rows.length}</small>
      </h3>
      {rows.length ? (
        <table aria-label={title}>
          <thead>
            <tr>
              <th>Field</th>
              <th>{subject} A</th>
              <th>{subject} B</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ path, before, after }) => (
              <tr key={path}>
                <td>
                  <code>{path}</code>
                </td>
                <td>
                  {before === undefined ? <small>Absent</small> : <code>{JSON.stringify(before)}</code>}
                </td>
                <td>{after === undefined ? <small>Absent</small> : <code>{JSON.stringify(after)}</code>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <small>{empty}</small>
      )}
    </section>
  );
}

function RunPicker({
  label,
  rows,
  value,
  other,
  onChange,
}: {
  label: string;
  rows: Entry[];
  value: Entry;
  other: Entry;
  onChange: (entry: Entry) => void;
}) {
  return (
    <label>
      {label}
      <select
        value={value.report.executionId}
        aria-label={label}
        onChange={(event) => onChange(rows.find((row) => row.report.executionId === event.target.value)!)}
      >
        {rows.map((row) => (
          <option
            key={row.report.executionId}
            value={row.report.executionId}
            disabled={row.report.executionId === other.report.executionId}
          >
            {row.report.executionId.slice(0, 8)} · {row.name} · {row.source} · {clock(row.at)}
          </option>
        ))}
      </select>
      <small>
        {value.source} · {new Date(value.at).toLocaleString()}
      </small>
    </label>
  );
}

function Comparison({ rows, close }: { rows: Entry[]; close: () => void }) {
  const [b, setB] = useState(rows[0]!);
  const [a, setA] = useState(() => rows.slice(1).find((r) => r.workflowId === b.workflowId) ?? rows[1]!);
  const diff = compareRuns(a, b);
  const delta = (n: number, suffix = "") => {
    if (suffix && n && Math.abs(n) < 0.05) return n > 0 ? "+<0.1 ms" : "−<0.1 ms";
    return (n > 0 ? "+" : "") + (suffix ? fmt(n) : n) + suffix;
  };
  const verdict = (row: Entry) =>
    row.correct === undefined ? "Unchecked" : row.correct ? "Passed" : "Failed";
  const metrics = [
    ["Status", a.report.status, b.report.status],
    ["Guard", a.report.guard ?? "—", b.report.guard ?? "—"],
    [
      "Latency",
      fmt(a.report.durationMs) + " ms",
      fmt(b.report.durationMs) + " ms",
      delta(diff.latencyMs, " ms"),
    ],
    ["Model calls", a.report.modelCallCount, b.report.modelCallCount, delta(diff.modelCalls)],
    ...(a.correct !== undefined || b.correct !== undefined ? [["Check", verdict(a), verdict(b)]] : []),
  ];
  return (
    <dialog
      className="comparison"
      aria-label="Compare runs"
      onCancel={close}
      ref={(el) => {
        if (el && !el.open) el.showModal();
      }}
    >
      <div className="bar">
        <h2>Compare runs</h2>
        <div className="row">
          <button
            aria-label="Export comparison"
            onClick={() => download("comparison", { runA: a, runB: b, difference: diff })}
          >
            <Download />
            Export
          </button>
          <button className="icon" aria-label="Close comparison" onClick={close}>
            <X />
          </button>
        </div>
      </div>
      <div className="pad stack">
        <div className="pickers">
          <RunPicker label="Run A" rows={rows} value={a} other={b} onChange={setA} />
          <button
            className="icon"
            aria-label="Swap runs"
            title="Swap runs"
            onClick={() => {
              setA(b);
              setB(a);
            }}
          >
            <ArrowLeftRight />
          </button>
          <RunPicker label="Run B" rows={rows} value={b} other={a} onChange={setB} />
        </div>
        {(a.workflowId !== b.workflowId || a.source !== b.source) && (
          <small className="warn">
            These runs use different {a.workflowId !== b.workflowId ? "workflows" : "sources"}. Timings may
            reflect different conditions.
          </small>
        )}
        <table aria-label="Run metrics">
          <thead>
            <tr>
              <th>Metric</th>
              <th>Run A</th>
              <th>Run B</th>
              <th>B − A</th>
            </tr>
          </thead>
          <tbody>
            {metrics.map(([label, before, after, change]) => (
              <tr key={label}>
                <td>{label}</td>
                <td>{before}</td>
                <td>{after}</td>
                <td>{change ?? (before === after ? "Same" : "Changed")}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <ChangeList title="Input changes" rows={diff.inputs} empty="Identical inputs" />
        <ChangeList
          title="Output changes"
          rows={diff.outputs}
          empty={diff.noOutputs ? "Neither run returned a workflow output." : "Identical outputs"}
        />
      </div>
    </dialog>
  );
}

// Take a stable, newest-first selection so a pending benchmark cannot change
// the pair while it is being inspected or exported.
export function CompareButton({ rows }: { rows: Entry[] }) {
  const [snapshot, set] = useState<Entry[]>();
  return (
    <>
      <button
        className="compare-button"
        disabled={rows.length < 2}
        title={rows.length < 2 ? "Select at least two executions" : "Compare matching executions"}
        onClick={() => set(rows.slice())}
      >
        <GitCompareArrows />
        Compare runs
      </button>
      {snapshot && <Comparison rows={snapshot} close={() => set(undefined)} />}
    </>
  );
}
