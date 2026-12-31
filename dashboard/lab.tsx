import { memo, useLayoutEffect, useRef, useState } from "react";
import { Download, GitCompareArrows, Play, RotateCcw } from "lucide-react";
import { cases } from "./scenarios";
import {
  download,
  fmt,
  original,
  reference,
  sourceLabel,
  today,
  type Entry,
  type Host,
  type Recording,
} from "./model";
import { Details, Head, History, Runs, Empty } from "./overview";
import { quoteLabel, sessionMetrics, stayLabel, type Session } from "./benchmark-sessions";
import { CheckResult } from "./benchmark-check";
import { sessionLabel, SessionComparison } from "./session-comparison";
import { CompareButton } from "./comparison";
import { resolveArgs } from "../packages/workflow-ir";
import { searchPriceCents, type Trace } from "../packages/trace-recorder/schema";
import { comparisonArtifact, comparisonReport, labels } from "./benchmark-report";
import LiveEvaluation from "./live-evaluation";

// Never call a scripted, provider-unknown or unsuccessful trace a live baseline.
// Use only a matching two-read trace. The quote is checked independently
// against that turn's inventory, which may differ from the current one.
function baseline(trace: Trace) {
  const models = trace.spans.filter((s) => s.kind === "model_call");
  const tools = trace.spans.filter((s) => s.kind === "tool");
  const search = tools[0]?.search,
    quote = tools[1]?.quote;
  if (
    trace.status !== "ok" ||
    !models.length ||
    models.some((m) => m.mock !== false || m.status !== "ok") ||
    tools.length !== 2 ||
    !search?.result.ok ||
    !quote?.result.ok ||
    trace.consent.length
  )
    return;
  const { checkIn, checkOut, guests } = search.args;
  if (quote.args.checkIn !== checkIn || quote.args.checkOut !== checkOut || quote.args.guests !== guests)
    return;
  const input = {
    arrival: checkIn,
    nights: (Date.parse(checkOut) - Date.parse(checkIn)) / 86400000,
    party: guests,
  };
  try {
    if (original.workflow.version !== 1) return;
    resolveArgs(original.workflow.steps[0].args, input);
  } catch {
    return;
  }
  const rooms = search.result.freeRooms
    .map((r) => ({ room: r.roomId, total: searchPriceCents(r.price) }))
    .sort((a, b) => a.total - b.total);
  return {
    input,
    trace,
    correct:
      rooms[0]?.room === quote.args.roomId &&
      rooms[0].total === quote.result.totalCents &&
      rooms[1]?.total !== rooms[0].total,
  };
}

const referenceSession: Session = {
  id: 0,
  title: "Reference · " + sourceLabel,
  startedAt: reference[0]!.at,
  planned: reference.length,
  state: "complete",
  rows: reference,
};
const sessionLimit = 20;

function MeasuredExecutions({ rows }: { rows: Entry[] }) {
  const [filter, setFilter] = useState("all");
  const visible = rows.filter(
    (row) =>
      filter === "all" ||
      (filter === "failed" && row.correct === false) ||
      (filter === "passed" && row.correct === true) ||
      (filter === "guards" && !!row.report.guard),
  );
  return (
    <article>
      <div className="bar wrap">
        <h2>Measured executions</h2>
        <div className="actions">
          <select
            aria-label="Filter benchmark checks"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="all">All checks</option>
            <option value="failed">Failed checks</option>
            <option value="passed">Passed checks</option>
            <option value="guards">Guards</option>
          </select>
          {visible.length > 1 && <CompareButton rows={visible.slice().reverse()} />}
        </div>
      </div>
      <div className="scroller">
        {visible.length ? <History rows={visible} checks /> : <Empty>No executions match this filter.</Empty>}
      </div>
    </article>
  );
}

const FixtureFailures = memo(function FixtureFailures() {
  const failures = comparisonReport.modes.flatMap(({ mode, failureIds }) =>
    comparisonArtifact.rows.filter((r) => failureIds.includes(r.id)).map((row) => ({ mode, row })),
  );
  const [index, select] = useState(0);
  const selected = failures[index];
  if (!selected) return null;
  const { mode, row } = selected;
  const result = row.modes[mode];
  const describe = (status: string, room?: string, cents?: number) =>
    room && cents !== undefined ? status + " · " + quoteLabel(room, cents) : status;
  return (
    <details className="pad fixture-failures">
      <summary>Inspect failed fixture checks</summary>
      <label>
        Failed fixture
        <select value={index} onChange={(event) => select(Number(event.target.value))}>
          {failures.map(({ mode, row }, i) => (
            <option key={mode + row.id} value={i}>
              {labels[mode]} · {row.id} · {row.category.replaceAll("_", " ")}
            </option>
          ))}
        </select>
      </label>
      <div className="check-result failed">
        <h3>
          {row.id} · {labels[mode]}
        </h3>
        <dl>
          <div>
            <dt>Expected</dt>
            <dd>{describe(row.expected, row.expectedRoom, row.expectedTotalCents)}</dd>
          </div>
          <div>
            <dt>Observed</dt>
            <dd>{describe(result.detail ?? result.status, result.roomId, result.totalCents)}</dd>
          </div>
        </dl>
      </div>
    </details>
  );
});

export default function Lab({
  host,
  append,
  records,
  open,
}: {
  host?: Host;
  append: (entry: Entry) => void;
  records: Recording[];
  open: () => void;
}) {
  const [recent, setRecent] = useState<Session[]>([]);
  const nextId = useRef(0);
  const [selected, select] = useState(0);
  const sessions = [...recent, referenceSession];
  const session = sessions.find((s) => s.id === selected) ?? referenceSession;
  const { rows } = session;
  const [comparing, showComparison] = useState(false);
  const [inspection, inspect] = useState<Entry>();
  const [n, count] = useState(12);
  const [busy, wait] = useState<AbortController>();
  const active = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => active.current?.abort(), []);
  const [pair, pick] = useState("");
  const options = records.flatMap((r) => baseline(r.trace) ?? []);
  const current = options.find((o) => o.trace.executionId === pair) ?? options[0];
  const summary = sessionMetrics(rows);
  const failures = rows.filter((r) => r.correct === false);
  const comparable = sessions.filter((s) => s.rows.length && s.state !== "running");
  async function measure(mode: "batch" | "paired" | "retry") {
    if (active.current || !host) return;
    const paired = mode === "paired";
    const values = paired
      ? [current!.input]
      : mode === "retry"
        ? failures.map((r) => r.input)
        : cases(today(), n);
    const id = ++nextId.current;
    const start: Session = {
      id,
      title:
        "Session " + id + (paired ? " · Agent match" : mode === "retry" ? " · Recheck of " + session.id : ""),
      startedAt: Date.now(),
      planned: values.length,
      state: "running",
      rows: [],
      traceId: paired ? current!.trace.executionId : undefined,
    };
    const controller = new AbortController();
    active.current = controller;
    wait(controller);
    setRecent((prev) => [start, ...prev].slice(0, sessionLimit));
    select(id);
    function update(changes: Partial<Session>) {
      setRecent((prev) => prev.map((s) => (s.id === id ? { ...s, ...changes } : s)));
    }
    const measured: Entry[] = [];
    try {
      for (const input of values) {
        if (controller.signal.aborted) break;
        const data = await host.measure(
          JSON.stringify(original.workflow),
          JSON.stringify(input),
          controller.signal,
        );
        const item: Entry = {
          ...data,
          workflowId: original.id,
          source: "Benchmark",
          name: original.name,
          input,
        };
        measured.push(item);
        update({ rows: [...measured] });
        append(item);
      }
      update({ state: controller.signal.aborted ? "stopped" : "complete" });
    } catch {
      update(
        controller.signal.aborted
          ? { state: "stopped" }
          : { state: "interrupted", interruptedInput: values[measured.length] },
      );
    } finally {
      active.current = null;
      wait(undefined);
    }
  }
  return (
    <>
      <Head title="Benchmark lab" sub="Check fresh guesthouse results and compare measured runs.">
        <select
          aria-label="Sample size"
          disabled={!!busy}
          value={n}
          onChange={(e) => count(Number(e.target.value))}
        >
          {[6, 12, 36].map((i) => (
            <option key={i} value={i}>
              {i} cases
            </option>
          ))}
        </select>
        {busy ? (
          <button onClick={() => busy.abort()}>Stop benchmark</button>
        ) : (
          <button className="primary" disabled={!host} onClick={() => measure("batch")}>
            <Play />
            Run benchmark
          </button>
        )}
      </Head>
      <article className="benchmark-session">
        <div className="bar wrap">
          <div className="actions">
            <h2>{busy ? "Measuring…" : "Session"}</h2>
            <select
              aria-label="Benchmark session"
              disabled={!!busy}
              value={session.id}
              onChange={(e) => select(Number(e.target.value))}
            >
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {sessionLabel(s)}
                </option>
              ))}
            </select>
          </div>
          <div className="actions">
            <button
              disabled={!!busy || !rows.length || comparable.length < 2}
              onClick={() => showComparison(true)}
            >
              <GitCompareArrows />
              Compare sessions
            </button>
            <button disabled={!rows.length || !!busy} onClick={() => download("benchmark", rows)}>
              <Download />
              Export results
            </button>
          </div>
        </div>
        <div className="pad">
          <div className="session-checks">
            <div className="row between wrap">
              <div className="row wrap" role="status">
                <b className={failures.length ? "bad" : ""}>
                  {summary.passed + summary.failed
                    ? summary.passed + "/" + (summary.passed + summary.failed) + " checks passed"
                    : busy ? "Waiting for first check…" : "No checks returned"}
                </b>
                {failures.length > 0 && <span className="status bad">{failures.length} failed</span>}
                {!!summary.unchecked && <small>{summary.unchecked} unchecked</small>}
                <small>
                  {summary.guarded} guarded · {rows.length}/{session.planned} measured
                </small>
              </div>
              <small>
                {recent.length
                  ? "Last " + sessionLimit + " sessions kept until reload"
                  : "Run a benchmark to compare with this reference"}
              </small>
            </div>
            <div className="case-strip" role="group" aria-label="Inspect individual checks">
              {Array.from({ length: session.planned }, (_, i) => {
                const row = rows[i];
                if (!row) return <span key={i} />;
                const label =
                  "Case " +
                  (i + 1) +
                  " · " +
                  stayLabel(row.input) +
                  " · " +
                  (row.correct === false ? "Failed" : row.correct ? "Passed" : "Unchecked") +
                  (row.report.guard ? " · " + row.report.guard : "");
                return (
                  <button
                    key={i}
                    title={label}
                    aria-label={label}
                    onClick={() => inspect(row)}
                    className={
                      row.correct === false
                        ? "failed"
                        : row.correct
                          ? row.report.guard
                            ? "guarded"
                            : "passed"
                          : ""
                    }
                  />
                );
              })}
            </div>
            <small>
              Select a case to inspect it. Checks use the reservation book after timing. Amber marks a passing
              guard.
            </small>
            {session.state === "interrupted" && (
              <p className="error" role="alert">
                Measurement interrupted at case {rows.length + 1} · {stayLabel(session.interruptedInput)}. No
                report returned for this case. Verify the guesthouse connection before running again.
              </p>
            )}
            {session.state === "stopped" && (
              <small className="warn">
                Stopped after {rows.length} of {session.planned} reports. Unmeasured stays are excluded.
              </small>
            )}
          </div>
        </div>
        {rows.length > 0 && <Runs key={session.id} rows={rows} />}
      </article>
      {!!failures.length && (
        <article>
          <div className="bar wrap">
            <h2>Failed checks · {failures.length}</h2>
            <button disabled={!host || !!busy} onClick={() => measure("retry")}>
              <RotateCcw />
              Recheck failed
            </button>
          </div>
          <div className="pad stack failures">
            <small>Rechecking starts a separate session with fresh reads for these stays.</small>
            {failures.map((row) => (
              <details key={row.report.executionId} open={row === failures[0]}>
                <summary>
                  Case {rows.indexOf(row) + 1} · {stayLabel(row.input)}
                </summary>
                <CheckResult row={row} />
                <div className="row between wrap">
                  <small>Runtime · {row.report.message}</small>
                  <button onClick={() => inspect(row)}>Inspect execution</button>
                </div>
              </details>
            ))}
          </div>
        </article>
      )}
      {inspection && <Details entry={inspection} close={() => inspect(undefined)} />}
      {comparing && (
        <SessionComparison sessions={comparable} selected={session} close={() => showComparison(false)} />
      )}
      {!busy && !!rows.length && <MeasuredExecutions key={session.id} rows={rows} />}
      <article>
        <div className="bar wrap">
          <h2>Deterministic versioned comparison</h2>
          <button onClick={() => download("comparison-120", comparisonArtifact)}>
            Export raw comparison
          </button>
        </div>
        <p className="hint">
          Synthetic 120-case regression artifact, {comparisonReport.generatedAt.slice(0, 10)}. Correctness
          includes expected safe and compilation rejections. Task completion counts successful executions
          among runtime cases. No live model results are included.
        </p>
        <div className="overflow">
          <table>
            <thead>
              <tr>
                <th>Mode</th>
                <th>Applicable</th>
                <th>Passed</th>
                <th>Completed</th>
                <th>Safe rejections</th>
                <th>Expected compile rejections</th>
                <th>Unexpected failures</th>
                <th>Not applicable</th>
                <th>Correctness</th>
                <th>Task completion</th>
              </tr>
            </thead>
            <tbody>
              {comparisonReport.modes.map((m) => (
                <tr key={m.mode}>
                  <td>{labels[m.mode]}</td>
                  <td>{m.applicable}</td>
                  <td>{m.correct}</td>
                  <td>{m.completed}</td>
                  <td>{m.safe}</td>
                  <td>{m.compilation}</td>
                  <td>{m.failed}</td>
                  <td>{m.na}</td>
                  <td>{m.correctnessRate === null ? "—" : fmt(m.correctnessRate) + "%"}</td>
                  <td>{m.completionRate === null ? "—" : fmt(m.completionRate) + "%"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <FixtureFailures />
      </article>
      <article>
        <div className="bar wrap">
          <h2>Agent vs. compiled</h2>
          <button onClick={open}>Record agent turn</button>
        </div>
        <p className="hint">
          Compare a recorded, non-mock search and quote with a new run for the same stay. Request the lowest
          price without extras. Each result is judged against its own inventory. Imported traces are
          self-reported.
        </p>
        {current ? (
          <div className="pad stack">
            <div className="actions">
              <select
                aria-label="Agent baseline"
                value={current.trace.executionId}
                onChange={(e) => pick(e.target.value)}
              >
                {options.map((o) => (
                  <option key={o.trace.executionId} value={o.trace.executionId}>
                    {o.trace.executionId.slice(0, 8)} · {o.input.arrival}
                  </option>
                ))}
              </select>
              <button disabled={!host || !!busy} onClick={() => measure("paired")}>
                Run comparison
              </button>
            </div>
            <div className="overflow">
              <table>
                <thead>
                  <tr>
                    <th>Source</th>
                    <th>Latency</th>
                    <th>Model calls</th>
                    <th>Lowest quote</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Agent trace</td>
                    <td>{fmt(current.trace.durationMs)} ms</td>
                    <td>{current.trace.modelCallCount}</td>
                    <td>{current.correct ? "Correct" : "Incorrect"}</td>
                  </tr>
                  {session.traceId === current.trace.executionId && rows[0] && (
                    <tr>
                      <td>Compiled</td>
                      <td>{fmt(rows[0].report.durationMs)} ms</td>
                      <td>{rows[0].report.modelCallCount}</td>
                      <td>
                        {rows[0].correct && rows[0].report.status === "completed"
                          ? "Correct"
                          : rows[0].report.status === "completed"
                            ? "Incorrect"
                            : "Blocked"}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <Empty>No matching model trace. Scripted recordings are excluded.</Empty>
        )}
      </article>
      <LiveEvaluation />
    </>
  );
}
