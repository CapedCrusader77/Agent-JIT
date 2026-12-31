import { createContext, useContext, useState, useId, type ReactNode } from "react";
import {
  X,
  Play,
  ArrowRight,
  ArrowLeft,
  ChevronRight,
  Workflow,
  Activity,
  Cpu,
  Timer,
  Download,
  Search,
  ChartColumn,
  ChartSpline,
  Clock3,
  CircleCheck,
  ShieldAlert,
  CircleDot,
  ListFilter,
  RotateCcw,
} from "lucide-react";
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
  const Icon = ok ? CircleCheck : bad ? CircleDot : ShieldAlert;
  return (
    <span className={"status " + (ok ? "good" : bad ? "bad" : "warn")}>
      <Icon />
      {status}
    </span>
  );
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
        <div className={report.status === "completed" ? "result-message" : "result-message warn"}>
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
            <RotateCcw />
            Review rerun
          </button>
          <button onClick={() => download("execution", entry)}>
            <Download />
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
              <th aria-label="Inspect" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const { report } = row;
              return (
                <tr key={report.executionId} onClick={() => set(row)}>
                  <td>
                    <button
                      className="link run-name"
                      aria-label={(checks ? stayLabel(row.input) : row.name) + " · " + report.executionId.slice(0, 8)}
                    >
                      {checks ? stayLabel(row.input) : <><Workflow />{row.name}</>}
                    </button>
                    {checks && <small className={row.correct === false ? "bad" : "check-verdict"}>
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
                  <td>
                    <ChevronRight />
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
      <span>
        Run #{item.run} · {item.status}
      </span>
      <b>{fmt(item.ms)} ms</b>
    </div>
  ) : null;
}

function Latency({ rows, line, p95 }: { rows: Entry[]; line: boolean; p95: number }) {
  const [item, set] = useState<Entry>();
  const gradient = useId();
  const data = rows.map((r, i) => {
    const ms = r.report.durationMs;
    return { run: i + 1, ms, status: r.report.status, [outcome(r)]: ms };
  });
  const Chart = line ? AreaChart : BarChart;
  return (
    <>
      <div className="chart">
        {!rows.length ? (
          <Empty>No timings available yet.</Empty>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            {/* Resolve hover before a click in the same frame, including quick taps. */}
            <Chart
              data={data}
              margin={{ left: 0, right: 10, top: 8, bottom: 2 }}
              throttledEvents={[]}
              onClick={(state) => {
                if (state.isTooltipActive && state.activeTooltipIndex != null)
                  set(rows[Number(state.activeTooltipIndex)]);
              }}
            >
              <defs>
                <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--completed)" stopOpacity=".34" />
                  <stop offset="100%" stopColor="var(--completed)" stopOpacity=".01" />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="3 4" />
              <XAxis
                dataKey="run"
                tick={{ fill: "var(--dim)" }}
                tickLine={false}
                axisLine={false}
                tickMargin={10}
                minTickGap={22}
                interval="preserveStartEnd"
                tickFormatter={(n) => "#" + n}
              />
              <YAxis
                width={62}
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
                  stroke="var(--accent)"
                  strokeWidth={2.5}
                  fill={"url(#" + gradient + ")"}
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
                    maxBarSize={26}
                    radius={[3, 3, 0, 0]}
                    isAnimationActive={false}
                  />
                ))
              )}
              <ReferenceLine y={p95} stroke="var(--purple)" strokeDasharray="5 4" strokeWidth={1.5} />
            </Chart>
          </ResponsiveContainer>
        )}
      </div>
      {item && <Details entry={item} close={() => set(undefined)} />}
    </>
  );
}

function Metrics({ summary: s, count }: { summary: ReturnType<typeof stats>; count?: number }) {
  const tiles = [
    ...(count === undefined ? [] : [[Workflow, "Workflows", count, "teal"] as const]),
    [Activity, "Executions", s.n, "blue"],
    [Cpu, "Model calls", s.calls, "violet"],
    [Timer, "Median latency", s.n ? fmt(s.median) : "—", "orange"],
  ] as const;
  return (
    <dl className="metrics">
      {tiles.map(([Icon, label, value, tint]) => (
        <div key={label}>
          <dt>
            <span className={"tile " + tint}>
              <Icon />
            </span>
            {label}
          </dt>
          <dd>
            <strong>{value}</strong>
            {label === "Median latency" && !!s.n && <span> ms</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function Runs({ rows, count }: { rows: Entry[]; count?: number }) {
  const s = stats(rows);
  const [line, setLine] = useState(false);
  let offset = 0;
  return (
    <div className="runs">
      <Metrics summary={s} count={count} />
      <div className="plots">
        <section className="latency">
          <div className="bar wrap">
            <h2>Execution latency</h2>
            <div className="row">
              {!!s.n && <span className="percentile">p95 · {fmt(s.p95)} ms</span>}
              <div className="segmented" role="group" aria-label="Latency chart style">
                <button
                  title="Bar chart"
                  aria-label="Bar chart"
                  aria-pressed={!line}
                  onClick={() => setLine(false)}
                >
                  <ChartColumn />
                </button>
                <button
                  title="Line chart"
                  aria-label="Line chart"
                  aria-pressed={line}
                  onClick={() => setLine(true)}
                >
                  <ChartSpline />
                </button>
              </div>
            </div>
          </div>
          <Latency rows={rows} line={line} p95={s.p95} />
        </section>
        <section className="outcomes">
          <div className="bar">
            <h2>Run outcomes</h2>
          </div>
          <div className="distribution">
            <div className="ring">
              <svg viewBox="0 0 120 120" aria-hidden="true">
                <circle cx="60" cy="60" r="51" stroke="var(--well)" />
                {outcomes.map(([key]) => {
                  if (!s[key]) return null;
                  const length = (s[key] * 100) / s.n;
                  const start = offset;
                  offset += length;
                  return (
                    <circle
                      key={key}
                      cx="60"
                      cy="60"
                      r="51"
                      pathLength={100}
                      stroke={"var(--" + key + ")"}
                      strokeDasharray={Math.max(length * 0.8, length - (length === 100 ? 0 : 0.8)) + " 100"}
                      strokeDashoffset={-start}
                    />
                  );
                })}
              </svg>
              <div>
                <b>{s.n ? s.rate + "%" : "—"}</b>Completion
              </div>
            </div>
            <dl>
              {outcomes.map(([key, label]) => (
                <div key={key}>
                  <dt>
                    <i className={key} />
                    {label}
                  </dt>
                  <dd>{s[key]}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
      </div>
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
              {expanded ? (
                <>
                  <ArrowLeft />
                  Show recent
                </>
              ) : (
                <>
                  View all
                  <ArrowRight />
                </>
              )}
            </button>
          )}
        </div>
      </div>
      {expanded && (
        <div className="row wrap filters">
          <label className="search">
            <Search />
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
            <Download />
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
  const session = selected.length - reference;
  const label = (n: number, source: string) => n + " " + source + (n === 1 ? " run" : " runs");
  return (
    <>
      <Head
        title="Dashboard"
        sub={[
          filter !== "This session" && label(reference, "reference"),
          filter !== "Reference" && label(session, "session"),
        ]
          .filter(Boolean)
          .join(" · ")}
      >
        <label className="source">
          <ListFilter />
          <select aria-label="Execution source" value={filter} onChange={(e) => choose(e.target.value)}>
            <option>All runs</option>
            <option>This session</option>
            <option>Reference</option>
          </select>
        </label>
        <button className="primary" onClick={() => go("runner")}>
          <Play fill="currentColor" />
          Run workflow
        </button>
      </Head>
      <Runs rows={selected} count={count} />
      <Recent key={filter} rows={selected} />
      <p className="foot">
        <Clock3 />
        {reference > 0 && "Reference data from " + sourceLabel + ". "}Session runs stay in this tab.
      </p>
    </>
  );
}
