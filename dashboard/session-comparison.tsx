import { useState } from "react";
import { ArrowLeftRight, Download, X } from "lucide-react";
import { clock, download, fmt, type Entry } from "./model";
import { compareSessions, sessionMetrics, stayLabel, type Session } from "./benchmark-sessions";
import { CheckResult } from "./benchmark-check";

export function sessionLabel(s: Session) {
  return [
    s.title,
    s.id ? clock(s.startedAt) : "",
    s.rows.length + "/" + s.planned,
    s.state === "complete" ? "" : s.state,
  ]
    .filter(Boolean)
    .join(" · ");
}

function delta(n: number, unit: string) {
  const sign = n > 0 ? "+" : n < 0 ? "−" : "";
  const magnitude = Math.abs(n);
  return sign + (unit && n && magnitude < 0.05 ? "<0.1" : unit ? fmt(magnitude) : magnitude) + unit;
}

type Metrics = ReturnType<typeof sessionMetrics>;
const metrics: [keyof Metrics, string, string][] = [
  ["executions", "Executions", ""],
  ["failed", "Failed checks", ""],
  ["passRate", "Check pass rate", "%"],
  ["completionRate", "Completion", "%"],
  ["guarded", "Guarded", ""],
  ["medianMs", "Median", " ms"],
  ["p95Ms", "p95", " ms"],
  ["totalMs", "Total runtime", " ms"],
  ["calls", "Model calls", ""],
];

function SessionMetrics({ a, b }: { a: Metrics; b: Metrics }) {
  return (
    <table aria-label="Session metrics">
      <thead>
        <tr>
          <th>Metric</th>
          <th>A</th>
          <th>B</th>
          <th>B − A</th>
        </tr>
      </thead>
      <tbody>
        {metrics.map(([key, label, unit]) => {
          const left = a[key],
            right = b[key];
          const value = (v: number | null) => (v === null ? "—" : unit ? fmt(v) + unit : v);
          return (
            <tr key={key}>
              <td>{label}</td>
              <td>{value(left)}</td>
              <td>{value(right)}</td>
              <td className={key === "failed" && b.failed > a.failed ? "bad" : ""}>
                {left === null || right === null ? "—" : delta(right - left, unit === "%" ? " pp" : unit)}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function ComparedCase({ label, row }: { label: string; row: Entry }) {
  return (
    <div>
      <small>
        {label} · {fmt(row.report.durationMs)} ms · {row.report.executionId.slice(0, 8)}
      </small>
      <CheckResult row={row} />
      {row.correct === false && <small>{row.report.message}</small>}
    </div>
  );
}

export function SessionComparison({
  sessions,
  selected,
  close,
}: {
  sessions: Session[];
  selected: Session;
  close: () => void;
}) {
  const [a, setA] = useState(
    () => sessions.find((s) => s.id < selected.id) ?? sessions.find((s) => s.id !== selected.id)!,
  );
  const [b, setB] = useState(selected);
  const [paired, setPaired] = useState(false);
  const [issuesOnly, setIssuesOnly] = useState(false);
  const diff = compareSessions(a.rows, b.rows);
  const { matches, onlyA, onlyB } = diff;
  const matchedOnly = paired && matches.length > 0;
  const visible = matches.filter((m) => !issuesOnly || m.change !== "Both passed");
  function picker(label: string, value: Session, other: Session, onChange: (s: Session) => void) {
    return (
      <label>
        {label}
        <select
          aria-label={label}
          value={value.id}
          onChange={(event) => onChange(sessions.find((s) => s.id === Number(event.target.value))!)}
        >
          {sessions.map((s) => (
            <option key={s.id} value={s.id} disabled={s.id === other.id}>
              {sessionLabel(s)}
            </option>
          ))}
        </select>
        <small>
          {new Date(value.startedAt).toLocaleString()} · {value.state}
        </small>
      </label>
    );
  }
  return (
    <dialog
      className="comparison session-comparison"
      aria-label="Compare sessions"
      onCancel={close}
      ref={(el) => {
        if (el && !el.open) el.showModal();
      }}
    >
      <div className="bar">
        <h2>Compare sessions</h2>
        <div className="row">
          <button
            aria-label="Export session comparison"
            onClick={() => download("benchmark-comparison", { sessionA: a, sessionB: b, difference: diff })}
          >
            <Download />
            Export
          </button>
          <button className="icon" aria-label="Close session comparison" onClick={close}>
            <X />
          </button>
        </div>
      </div>
      <div className="pad stack">
        <div className="pickers">
          {picker("Session A", a, b, setA)}
          <button
            className="icon"
            aria-label="Swap sessions"
            title="Swap sessions"
            onClick={() => {
              setA(b);
              setB(a);
            }}
          >
            <ArrowLeftRight />
          </button>
          {picker("Session B", b, a, setB)}
        </div>
        <div className="session-scope">
          <div className="row wrap between">
            <b>
              {matches.length} matched · {onlyA} only in A · {onlyB} only in B
            </b>
            <div className="segmented" role="group" aria-label="Comparison scope">
              <button aria-pressed={!matchedOnly} onClick={() => setPaired(false)}>
                All runs
              </button>
              <button disabled={!matches.length} aria-pressed={matchedOnly} onClick={() => setPaired(true)}>
                Matched only
              </button>
            </div>
          </div>
          <small>
            {matches.length
              ? "Stays match by workflow, arrival, nights and guests."
              : "No identical stays. Showing whole-session metrics."}
            {(!a.id || !b.id) && " The reference was measured separately."}
            {(a.state !== "complete" || b.state !== "complete") &&
              " Partial sessions include only returned reports."}
          </small>
        </div>
        <SessionMetrics {...(matchedOnly ? diff.matched : diff.all)} />
        <small>
          Rate differences use percentage points (pp). Runtime excludes the inventory check. Timings depend on
          the browser and site state.
        </small>
        {!!matches.length && (
          <>
            <div className="row wrap between">
              <h2>Matched stays</h2>
              <button
                className="compare-button"
                aria-pressed={issuesOnly}
                onClick={() => setIssuesOnly(!issuesOnly)}
              >
                Changes and failures only
              </button>
            </div>
            <div className="session-pairs" key={a.id + "-" + b.id}>
              {!visible.length && <small>All matched checks passed with unchanged expectations.</small>}
              {visible.map(({ indexA, indexB, change, deltaMs }) => {
                const left = a.rows[indexA]!,
                  right = b.rows[indexB]!;
                return (
                  <details key={indexA}>
                    <summary>
                      <span>{stayLabel(left.input)}</span>
                      <strong
                        className={
                          change === "Regressed" || change === "Both failed"
                            ? "bad"
                            : change === "Expectation changed"
                              ? "warn"
                              : ""
                        }
                      >
                        {change}
                      </strong>
                      <code>{delta(deltaMs, " ms")}</code>
                    </summary>
                    <div className="case-sides">
                      <ComparedCase label={"A · Case " + (indexA + 1)} row={left} />
                      <ComparedCase label={"B · Case " + (indexB + 1)} row={right} />
                    </div>
                  </details>
                );
              })}
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}
