import { createContext, useContext, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import {
  BarChart,
  Bar,
  AreaChart,
  Area,
  ResponsiveContainer,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from "recharts";
import { clock, download, fmt, outcome, pretty, sourceLabel, stats, type Entry, type Saved } from "./model";
import { checkInputs } from "./run-data";
import { CompareButton } from "./comparison";
import { CheckResult } from "./benchmark-check";
import { diagnose, stayLabel } from "./benchmark-sessions";

export const RunReview = createContext<{
  workflows: Saved[];
  review: (item: Saved, entry: Entry) => void;
} | null>(null);

export function Json({ data }: { data: unknown }) {
  return <pre>{pretty(data)}</pre>;
}
export function Head({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  return (
    <div className="heading">
      <div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {children && <div className="actions">{children}</div>}
    </div>
  );
}
export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}
export function Status({ status }: { status: string }) {
  const ok = status === "completed" || status === "ok";
  const bad = status === "error" || status === "timeout" || status === "unknown";
  return <span className={"status" + (ok ? "" : bad ? " bad" : " warn")}>{status}</span>;
}
export function Details({ entry, close }: { entry: Entry; close: () => void }) {
  const { report } = entry;
  const tools = useContext(RunReview);
  const workflow = tools?.workflows.find((w) => w.id === entry.workflowId);
  const [error, fail] = useState("");
  function reuse() {
    if (!tools || !workflow) return;
    try {
      checkInputs(workflow, entry.input);
      close();
      tools.review(workflow, entry);
    } catch {
      fail("These inputs no longer pass workflow validation.");
    }
  }
  const output = report.schemaOutput ?? report.output;
  return (
    <dialog
      aria-label="Execution details"
      ref={(el) => {
        if (el && !el.open) el.showModal();
      }}
      onCancel={close}
    >
      <div className="bar">
        <h2>Execution details</h2>
        <button className="icon" aria-label="Close" onClick={close}>
          <X />
        </button>
      </div>
      <div className="pad stack">
        <div className="row between wrap">
          <h2>{entry.name}</h2>
          <Status status={report.status} />
        </div>
        <div>
          <small>
            {entry.source} · {new Date(entry.at).toLocaleString()} · {fmt(report.durationMs)} ms ·{" "}
            {report.modelCallCount} model calls
          </small>
          <code className="execution-id">{report.executionId}</code>
        </div>
        <div className={report.status === "completed" ? undefined : "warn"}>
          {report.message}
          {report.guard && <code> {report.guard}</code>}
        </div>
        {entry.correct !== undefined && <CheckResult row={entry} />}
        <section>
          <h3>Task input</h3>
          <Json data={entry.input} />
        </section>
        {output !== undefined && (
          <section>
            <h3>Workflow output</h3>
            <Json data={output} />
          </section>
        )}
        <details>
          <summary>Raw execution report</summary>
          <Json data={entry} />
        </details>
        <div className="row wrap">
          <button className="primary" disabled={!workflow} onClick={reuse}>
            Review rerun
          </button>
          <button onClick={() => download("execution", entry)}>
            Export report
          </button>
        </div>
        {error && (
          <small className="error" role="alert">
            {error}
          </small>
        )}
        <small>
          {workflow
            ? "Opens the runner with these inputs. You’ll review permissions before any fresh reads."
            : "The original workflow is no longer available."}
        </small>
      </div>
    </dialog>
  );
}

export function History({ rows, checks = false }: { rows: Entry[]; checks?: boolean }) {
  const [item, set] = useState<Entry>();
  if (!rows.length) return <Empty>No executions to show.</Empty>;
  return (
    <>
      <div className="overflow history">
        <table>
          <thead>
            <tr>
              <th>{checks ? "Stay / check" : "Workflow"}</th>
              <th>Execution ID</th>
              <th>Status</th>
              <th>Source</th>
              <th className="num">Model calls</th>
              <th className="num">Latency</th>
              <th className="num">Time</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const { report } = row;
              return (
                <tr key={report.executionId} onClick={() => set(row)}>
                  <td>
                    <button
                      className="link"
                      aria-label={(checks ? stayLabel(row.input) : row.name) + " · " + report.executionId.slice(0, 8)}
                    >
                      {checks ? stayLabel(row.input) : row.name}
                    </button>
                    {checks && <small className={row.correct === false ? "bad" : undefined}>
                      {row.correct === false ? diagnose(row).issue : row.correct ? "Passed" : "Unchecked"}
                    </small>}
                  </td>
                  <td>
                    <code>{report.executionId.slice(0, 8)}</code>
                  </td>
                  <td>
                    <Status status={report.status} />
                  </td>
                  <td>{row.source}</td>
                  <td className="num">{report.modelCallCount}</td>
                  <td className="num">{fmt(report.durationMs)} ms</td>
                  <td className="num" title={new Date(row.at).toLocaleString()}>
                    {clock(row.at)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {item && <Details entry={item} close={() => set(undefined)} />}
    </>
  );
}

const outcomes = [
  ["completed", "Completed"],
  ["guarded", "Guarded"],
  ["other", "Other"],
] as const;
type Group = (typeof outcomes)[number][0] | "all";
type Point = { run: number; ms: number; status: string };
function RunTip({ active, payload }: { active?: boolean; payload?: readonly { payload?: Point }[] }) {
  const item = active ? payload?.[0]?.payload : undefined;
  return item ? (
    <div className="tip">
      Run {item.run}: {fmt(item.ms)} ms, {item.status}
    </div>
  ) : null;
}

function Latency({ rows, line }: { rows: Entry[]; line: boolean }) {
  const [item, set] = useState<Entry>();
  const data = rows.map((r, i) => {
    const ms = r.report.durationMs;
    return { run: i + 1, ms, status: r.report.status, [outcome(r)]: ms };
  });
  const { median, p95 } = stats(rows);
  // The two labels would overlap when the values are close together.
  const spread = p95 - median > 0.12 * Math.max(...data.map((d) => d.ms), 0);
  const label = (name: string, ms: number) => ({
    value: name + " " + fmt(ms),
    position: "right" as const,
    fill: "var(--dim)",
    fontSize: 12,
  });
  const Chart = line ? AreaChart : BarChart;
  return (
    <>
      <div className={"chart" + (rows.length ? "" : " none")}>
        {!rows.length ? (
          <Empty>No timings available yet.</Empty>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            {/* Resolve hover before a click in the same frame, including quick taps. */}
            <Chart
              data={data}
              margin={{ left: 0, right: 76, top: 8, bottom: 0 }}
              barCategoryGap="18%"
              throttledEvents={[]}
              onClick={(state) => {
                if (state.isTooltipActive && state.activeTooltipIndex != null)
                  set(rows[Number(state.activeTooltipIndex)]);
              }}
            >
              <CartesianGrid vertical={false} stroke="var(--line)" />
              <XAxis
                dataKey="run"
                tick={{ fill: "var(--dim)" }}
                tickLine={false}
                axisLine={{ stroke: "var(--edge)" }}
                tickMargin={8}
                minTickGap={22}
                interval="preserveStartEnd"
              />
              <YAxis
                width={52}
                tick={{ fill: "var(--dim)" }}
                tickLine={false}
                axisLine={false}
                tickFormatter={(n) => n + " ms"}
                tickMargin={8}
              />
              <Tooltip
                content={<RunTip />}
                cursor={line ? { stroke: "var(--edge)" } : { fill: "var(--hover)" }}
                isAnimationActive={false}
              />
              {line ? (
                <Area
                  dataKey="ms"
                  stroke="var(--ink)"
                  strokeWidth={1.5}
                  fill="var(--hover)"
                  type="linear"
                  isAnimationActive={false}
                  dot={rows.length === 1}
                  activeDot={{ r: 4 }}
                />
              ) : (
                outcomes.map(([key]) => (
                  <Bar
                    key={key}
                    dataKey={key}
                    stackId="run"
                    fill={"var(--" + key + ")"}
                    maxBarSize={22}
                    isAnimationActive={false}
                  />
                ))
              )}
              {spread && <ReferenceLine y={median} stroke="var(--dim)" label={label("median", median)} />}
              <ReferenceLine y={p95} stroke="var(--dim)" strokeDasharray="4 4" label={label("p95", p95)} />
            </Chart>
          </ResponsiveContainer>
        )}
      </div>
      {item && <Details entry={item} close={() => set(undefined)} />}
    </>
  );
}

// The outcome rows double as the chart legend.
function Metrics({ summary: s, count }: { summary: ReturnType<typeof stats>; count?: number }) {
  const time = (ms: number) => (s.n ? fmt(ms) + " ms" : "—");
  const lines: { label: string; value: ReactNode; swatch?: string }[] = [
    ...(count === undefined ? [] : [{ label: "Workflows", value: count }]),
    { label: "Executions", value: s.n },
    ...outcomes.map(([key, label]) => ({ label, value: s[key], swatch: key })),
    { label: "Completion", value: s.n ? s.rate + "%" : "—" },
    { label: "Model calls", value: s.calls },
    { label: "Median latency", value: time(s.median) },
    { label: "p95 latency", value: time(s.p95) },
  ];
  return (
    <dl className="metrics">
      {lines.map(({ label, value, swatch }) => (
        <div key={label}>
          {swatch && <i className={swatch} />}
          <dt>{label}</dt>
          <dd>
            <strong>{value}</strong>
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function Runs({ rows, count }: { rows: Entry[]; count?: number }) {
  const [line, setLine] = useState(false);
  return (
    <div className="runs">
      <section>
        <div className="bar wrap">
          <h2>Execution latency</h2>
          <div className="segmented" role="group" aria-label="Latency chart style">
            <button aria-label="Bar chart" aria-pressed={!line} onClick={() => setLine(false)}>
              Bar
            </button>
            <button aria-label="Line chart" aria-pressed={line} onClick={() => setLine(true)}>
              Line
            </button>
          </div>
        </div>
        <Latency rows={rows} line={line} />
      </section>
      <Metrics summary={stats(rows)} count={count} />
    </div>
  );
}

function Recent({ rows }: { rows: Entry[] }) {
  const [expanded, expand] = useState(false);
  const [query, search] = useState("");
  const [group, filter] = useState<Group>("all");
  const [page, show] = useState(0);
  const term = query.trim().toLowerCase();
  const matching = rows
    .filter(
      (r) =>
        (group === "all" || outcome(r) === group) &&
        (!term ||
          [r.name, r.report.executionId, r.report.status, r.report.guard, r.source].some((v) =>
            v?.toLowerCase().includes(term),
          )),
    )
    .reverse();
  const limit = 10;
  const start = page * limit;
  return (
    <article className="recents">
      <div className="bar wrap">
        <h2>{expanded ? "Execution history" : "Recent executions"}</h2>
        <div className="actions history-actions">
          {rows.length > 1 && <CompareButton rows={expanded ? matching : rows.slice().reverse()} />}
          {!!rows.length && (
            <button
              className="link more"
              onClick={() => {
                expand(!expanded);
                show(0);
              }}
            >
              {expanded ? "Show recent" : "View all"}
            </button>
          )}
        </div>
      </div>
      {expanded && (
        <div className="row wrap filters">
          <label className="search">
            <input
              type="search"
              aria-label="Search executions"
              placeholder="Search workflows, IDs or status"
              value={query}
              onChange={(e) => {
                search(e.target.value);
                show(0);
              }}
            />
          </label>
          <select
            aria-label="Filter by outcome"
            value={group}
            onChange={(e) => {
              filter(e.target.value as Group);
              show(0);
            }}
          >
            <option value="all">All outcomes</option>
            {outcomes.map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
          <button disabled={!matching.length} onClick={() => download("executions", matching)}>
            Export results
          </button>
        </div>
      )}
      {!rows.length ? (
        <Empty>No runs in this selection. Run a workflow to see its timing and output.</Empty>
      ) : expanded && !matching.length ? (
        <div className="empty">
          No matching executions.{" "}
          <button
            className="link more"
            onClick={() => {
              search("");
              filter("all");
            }}
          >
            Clear filters
          </button>
        </div>
      ) : (
        <History rows={expanded ? matching.slice(start, start + limit) : rows.slice(-5).reverse()} />
      )}
      {expanded && matching.length > 0 && (
        <div className="pager row">
          <small>
            {start + 1}–{Math.min(start + limit, matching.length)} of {matching.length}
          </small>
          <button disabled={!page} onClick={() => show(page - 1)}>
            Previous
          </button>
          <button disabled={start + limit >= matching.length} onClick={() => show(page + 1)}>
            Next
          </button>
        </div>
      )}
    </article>
  );
}

export function Overview({ rows, count, go }: { rows: Entry[]; count: number; go: (path: string) => void }) {
  const [filter, choose] = useState("All runs");
  const selected = rows.filter(
    (r) =>
      filter === "All runs" || (filter === "Reference" ? r.source === "Reference" : r.source !== "Reference"),
  );
  const reference = selected.filter((r) => r.source === "Reference").length;
  return (
    <>
      <Head title="Dashboard">
        <select aria-label="Execution source" value={filter} onChange={(e) => choose(e.target.value)}>
          <option>All runs</option>
          <option>This session</option>
          <option>Reference</option>
        </select>
        <button className="primary" onClick={() => go("runner")}>
          Run workflow
        </button>
      </Head>
      <Runs rows={selected} count={count} />
      <Recent key={filter} rows={selected} />
      <p className="foot">
        {reference > 0 && "Includes " + reference + " guesthouse reference runs measured in " + sourceLabel + ". "}
        Session runs stay in this tab.
      </p>
    </>
  );
}
