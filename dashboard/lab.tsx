import { useLayoutEffect, useRef, useState } from "react";
import { Download, Play, ScanLine } from "lucide-react";
import { cases } from "./scenarios";
import {
  download,
  fmt,
  original,
  reference,
  stats,
  today,
  type Entry,
  type Host,
  type Recording,
} from "./model";
import { Head, History, Latency, Empty } from "./overview";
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
  const [rows, set] = useState(reference);
  const [n, count] = useState(12);
  const [error, fail] = useState("");
  const [busy, wait] = useState<AbortController>();
  const active = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => active.current?.abort(), []);
  const [pair, pick] = useState("");
  const [matched, compare] = useState("");
  const options = records.flatMap((r) => baseline(r.trace) ?? []);
  const current = options.find((o) => o.trace.executionId === pair) ?? options[0];
  const summary = stats(rows);
  async function measure(paired: boolean) {
    const controller = new AbortController();
    active.current = controller;
    wait(controller);
    fail("");
    set([]);
    compare("");
    try {
      const values = paired ? [current!.input] : cases(today(), n);
      for (const input of values) {
        if (controller.signal.aborted) break;
        const data = await host!.measure(
          JSON.stringify(original.workflow),
          JSON.stringify(input),
          controller.signal,
        );
        const item: Entry = { ...data, source: "Benchmark", name: original.name, input };
        set((prev) => [...prev, item]);
        append(item);
        if (paired) compare(current!.trace.executionId);
      }
    } catch {
      fail("Measurement interrupted. Verify the guesthouse connection.");
    } finally {
      active.current = null;
      wait(undefined);
    }
  }
  return (
    <>
      <Head title="Benchmark lab" sub="Measure fresh room searches and quotes against guesthouse inventory.">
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
          <button className="primary" disabled={!host} onClick={() => measure(false)}>
            <Play />
            Run benchmark
          </button>
        )}
      </Head>
      <LiveEvaluation />
      <article>
        <div className="bar wrap">
          <h2>Deterministic versioned comparison</h2>
          <button onClick={() => download("comparison-120", comparisonArtifact)}><Download /> Export raw comparison</button>
        </div>
        <p className="hint">
          Synthetic 120-case regression artifact · {comparisonReport.generatedAt.slice(0, 10)}.
          Correctness includes expected safe and compilation rejections. Task completion counts successful
          executions among runtime cases. No live model results are included.
        </p>
        <div className="overflow">
          <table>
            <thead><tr>
              <th>Mode</th><th>Applicable</th><th>Passed</th><th>Completed</th><th>Safe rejections</th><th>Expected compile rejections</th>
              <th>Unexpected failures</th><th>Not applicable</th><th>Correctness</th><th>Task completion</th>
            </tr></thead>
            <tbody>{comparisonReport.modes.map(m => <tr key={m.mode}>
              <td>{labels[m.mode]}</td><td>{m.applicable}</td><td>{m.correct}</td><td>{m.completed}</td><td>{m.safe}</td><td>{m.compilation}</td>
              <td>{m.failed}</td><td>{m.na}</td>
              <td>{m.correctnessRate === null ? "—" : fmt(m.correctnessRate) + "%"}</td>
              <td>{m.completionRate === null ? "—" : fmt(m.completionRate) + "%"}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </article>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <article>
        <div className="bar wrap">
          <h2>
            {busy
              ? "Measuring…"
              : rows[0]?.source === "Reference"
                ? "Reference benchmark"
                : "Session benchmark"}
          </h2>
          <button disabled={!rows.length || !!busy} onClick={() => download("benchmark", rows)}>
            <Download />
            Export results
          </button>
        </div>
        <p className="hint">Browser reference and session measurements use the local runtime. Scripted reference runs are not live model evaluations.</p>
        <div className="pad row wrap">
          <code>{rows.length} runs</code>
          <code>{summary.calls} model calls</code>
          <code>Median {rows.length ? fmt(summary.median) : "—"} ms</code>
          <code>p95 {rows.length ? fmt(summary.p95) : "—"} ms</code>
          <code className={rows.every((r) => r.correct) ? "accent" : "error"}>
            {rows.filter((r) => r.correct).length}/{rows.length} checks passed
          </code>
        </div>
        <Latency rows={rows} />
        <p className="pad">
          Each run is checked against the site's reservation book after timing. Expected empty stays pass only
          when the workflow blocks. Completion rate {summary.n ? summary.rate + "%" : "—"}.
        </p>
      </article>
      <article>
        <div className="bar wrap">
          <h2>Agent vs. compiled</h2>
          <button onClick={open}>
            <ScanLine />
            Record agent turn
          </button>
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
              <button disabled={!host || !!busy} onClick={() => measure(true)}>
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
                  {matched === current.trace.executionId && rows[0] && (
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
      <article>
        <div className="bar">
          <h2>Measured executions</h2>
        </div>
        <History rows={rows} />
      </article>
    </>
  );
}
