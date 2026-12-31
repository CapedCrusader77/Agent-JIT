import { useMemo, useState } from "react";
import { ArrowLeftRight, Download, GitCompareArrows, X } from "lucide-react";
import { ChangeList } from "./comparison";
import { clock, download, fmt, type Recording } from "./model";
import { compareTraces, reportedTokens, siteName, toolsIn } from "./trace-data";

function Picker({
  label,
  records,
  current,
  other,
  select,
}: {
  label: string;
  records: Recording[];
  current: Recording;
  other: Recording;
  select: (r: Recording) => void;
}) {
  return (
    <label>
      {label}
      <select
        aria-label={label}
        value={current.trace.executionId}
        onChange={(e) => select(records.find((r) => r.trace.executionId === e.target.value)!)}
      >
        {records.map((r) => (
          <option key={r.trace.executionId} value={r.trace.executionId} disabled={r === other}>
            {r.trace.executionId.slice(0, 8)} · {siteName(r.trace.origin)} · {clock(r.trace.startedAt)}
          </option>
        ))}
      </select>
      <small>
        {current.source} · {new Date(current.trace.startedAt).toLocaleString()}
      </small>
    </label>
  );
}

const ms = (n?: number) => (n === undefined ? "—" : fmt(n) + " ms");
function delta(n?: number, time = false) {
  if (n === undefined) return "—";
  if (time && n && Math.abs(n) < 0.05) return n > 0 ? "+<0.1 ms" : "−<0.1 ms";
  return (n > 0 ? "+" : "") + (time ? ms(n) : n);
}

function TraceComparison({ records, close }: { records: Recording[]; close: () => void }) {
  const [first, setFirst] = useState(records[0]!);
  const [second, setSecond] = useState(records[1]!);
  const [onlyChanges, filter] = useState(false);
  const a = first.trace,
    b = second.trace;
  const diff = useMemo(() => compareTraces(a, b), [a, b]);
  const metrics = [
    ["Status", a.status, b.status, a.status === b.status ? "Same" : "Changed"],
    ["Duration", ms(a.durationMs), ms(b.durationMs), delta(diff.durationDeltaMs, true)],
    ["Tool calls", toolsIn(a).length, toolsIn(b).length, delta(diff.toolCallDelta)],
    ["Model calls", a.modelCallCount, b.modelCallCount, delta(diff.modelCallDelta)],
    ["Reported tokens", reportedTokens(a) ?? "—", reportedTokens(b) ?? "—", delta(diff.tokenDelta)],
    ["Consent events", a.consent.length, b.consent.length, delta(b.consent.length - a.consent.length)],
  ];
  const visible = diff.spans.filter((s) => !onlyChanges || s.state !== "Matched");
  function exportData() {
    download("trace-comparison", {
      traceA: { source: first.source, trace: a },
      traceB: { source: second.source, trace: b },
      difference: diff,
    });
  }
  return (
    <dialog
      className="comparison trace-comparison"
      aria-label="Compare traces"
      ref={(el) => {
        if (el && !el.open) el.showModal();
      }}
      onCancel={close}
    >
      <div className="bar">
        <h2>Compare traces</h2>
        <div className="row">
          <button aria-label="Export trace comparison" onClick={exportData}>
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
          <Picker label="Trace A" records={records} current={first} other={second} select={setFirst} />
          <button
            className="icon"
            aria-label="Swap traces"
            title="Swap traces"
            onClick={() => {
              setFirst(second);
              setSecond(first);
            }}
          >
            <ArrowLeftRight />
          </button>
          <Picker label="Trace B" records={records} current={second} other={first} select={setSecond} />
        </div>
        {(a.origin !== b.origin || first.source !== second.source) && (
          <small className="warn">
            These traces have different origins or sources. Their timings may reflect different conditions.
          </small>
        )}
        <table aria-label="Trace metrics">
          <thead>
            <tr>
              <th>Metric</th>
              <th>Trace A</th>
              <th>Trace B</th>
              <th>B − A</th>
            </tr>
          </thead>
          <tbody>
            {metrics.map(([name, left, right, change]) => (
              <tr key={name}>
                <td>{name}</td>
                <td>{left}</td>
                <td>{right}</td>
                <td>{change}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <small>Totals require a recorded token count for every model call. A dash means unavailable.</small>
        <div className="row between wrap">
          <h3>Span comparison · {visible.length}</h3>
          <label className="row">
            <input type="checkbox" checked={onlyChanges} onChange={(e) => filter(e.target.checked)} />
            Hide timing-only matches
          </label>
        </div>
        <small>
          Matched by origin, operation and occurrence in recording order. Expand a span for field changes.
        </small>
        <div className="span-pairs" key={a.executionId + b.executionId}>
          {visible.map((s) => (
            <details key={s.key}>
              <summary>
                <code>
                  {s.name} #{s.occurrence}
                </code>
                <span className={s.state === "Matched" ? "" : "warn"}>{s.state}</span>
                <code>{delta(s.durationDeltaMs, true)}</code>
              </summary>
              <div>
                <small>{s.origin}</small>
                <table aria-label={s.name + " timings " + s.occurrence}>
                  <thead>
                    <tr>
                      <th>Span</th>
                      <th>Order</th>
                      <th>Start</th>
                      <th>Duration</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[s.a, s.b].map((row, i) => (
                      <tr key={i}>
                        <td>
                          {i ? "B" : "A"} · {row?.id ?? "Absent"}
                        </td>
                        <td>{row?.position ?? "—"}</td>
                        <td>{ms(row?.startMs)}</td>
                        <td>{ms(row?.durationMs)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <ChangeList
                  title="Span field changes"
                  rows={s.fields}
                  subject="Trace"
                  empty="No recorded field changes."
                />
              </div>
            </details>
          ))}
          {!visible.length && (
            <small>{onlyChanges ? "No structural or field changes." : "Neither trace contains spans."}</small>
          )}
        </div>
        <ChangeList
          title="Consent changes"
          rows={diff.consent}
          subject="Trace"
          empty={
            a.consent.length
              ? "Identical recorded decisions and timing."
              : "Neither trace recorded a consent event."
          }
        />
        <small>Comparison and export use both complete traces, including recorded tool data.</small>
      </div>
    </dialog>
  );
}

export function CompareTraces({ records, selected }: { records: Recording[]; selected?: Recording }) {
  const [snapshot, set] = useState<Recording[]>();
  return (
    <>
      <button
        disabled={!selected || records.length < 2}
        title="Compare two matching recorded turns"
        onClick={() => selected && set([selected, ...records.filter((r) => r !== selected)])}
      >
        <GitCompareArrows />
        Compare traces
      </button>
      {snapshot && <TraceComparison records={snapshot} close={() => set(undefined)} />}
    </>
  );
}
