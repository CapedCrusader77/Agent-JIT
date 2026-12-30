import { useId, useState, type ReactNode } from "react";
import {
  Activity,
  Box,
  Cpu,
  Timer,
  ChevronRight,
  ArrowRight,
  Play,
  GitBranch,
  Clock3,
  Download,
  X,
  ShieldCheck,
  CheckCircle2,
  Terminal,
  AlertTriangle,
} from "lucide-react";
import {
  AreaChart,
  Area,
  ResponsiveContainer,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from "recharts";
import { clock, download, fmt, pretty, sourceLabel, stats, type Entry } from "./model";

export function Json({ data }: { data: unknown }) {
  return <pre>{pretty(data)}</pre>;
}
export function Head({ title, sub, children }: { title: string; sub: string; children?: ReactNode }) {
  return (
    <div className="heading">
      <div>
        <h1>{title}</h1>
        <p>{sub}</p>
      </div>
      <div className="actions">{children}</div>
    </div>
  );
}
export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="empty">
      <Terminal />
      {children}
    </div>
  );
}
export function Status({ status }: { status: string }) {
  const ok = status === "completed" || status === "ok";
  return (
    <span className={"status " + (ok ? "good" : "warn")}>
      {ok ? <CheckCircle2 /> : <AlertTriangle />}
      {status}
    </span>
  );
}
export function Details({ entry, close }: { entry: Entry; close: () => void }) {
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
        <div className="row">
          <Status status={entry.report.status} />
          <span>{entry.source}</span>
          <button onClick={() => download("execution", entry)}>
            <Download /> Export
          </button>
        </div>
        <Json data={entry} />
      </div>
    </dialog>
  );
}
export function History({ rows }: { rows: Entry[] }) {
  const [item, set] = useState<Entry>();
  return (
    <>
      {rows.length ? (
        <div className="overflow">
          <table>
            <thead>
              <tr>
                {["Workflow", "Execution ID", "Status", "Model calls", "Latency", "Time", ""].map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.report.executionId} onClick={() => set(r)}>
                  <td>
                    <button className="link name">
                      <span className="smallIcon">
                        <GitBranch />
                      </span>
                      {r.name}
                    </button>
                  </td>
                  <td>
                    <code>{r.report.executionId.slice(0, 8)}</code>
                  </td>
                  <td>
                    <Status status={r.report.status} />
                  </td>
                  <td>
                    <code>{r.report.modelCallCount}</code>
                  </td>
                  <td>
                    <code>{fmt(r.report.durationMs)} ms</code>
                  </td>
                  <td title={new Date(r.at).toLocaleString()}>
                    <code>{clock(r.at)}</code>
                  </td>
                  <td>
                    <ChevronRight size={15} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>No executions in this selection. Run a workflow to start measuring.</Empty>
      )}
      {item && <Details entry={item} close={() => set(undefined)} />}
    </>
  );
}
export function Latency({ rows }: { rows: Entry[] }) {
  const glow = useId();
  const s = stats(rows);
  const data = rows.map((r, i) => ({ run: i + 1, ms: +fmt(r.report.durationMs) }));
  return (
    <div className="chart">
      {!rows.length ? (
        <Empty>No timings available</Empty>
      ) : (
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ left: 0, right: 14, top: 12, bottom: 2 }}>
            <defs>
              <linearGradient id={glow} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#22d8a0" stopOpacity={0.32} />
                <stop offset="100%" stopColor="#22d8a0" stopOpacity={0.008} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="#2a3039" strokeDasharray="3 4" />
            <XAxis
              dataKey="run"
              tickFormatter={(n) => "#" + n}
              tickLine={false}
              axisLine={false}
              tickMargin={10}
              minTickGap={22}
              interval="preserveStartEnd"
            />
            <YAxis
              width={60}
              tickLine={false}
              axisLine={false}
              tickFormatter={(n) => n + " ms"}
              tickMargin={8}
            />
            <Tooltip
              labelFormatter={(n) => "Execution #" + n}
              formatter={(v) => [v + " ms", "Latency"]}
              contentStyle={{ background: "#141920", border: "1px solid #303843", borderRadius: 8 }}
              cursor={{ stroke: "#62727f" }}
            />
            <ReferenceLine y={+fmt(s.p95)} stroke="#b99cfa" strokeDasharray="6 5" />
            <Area
              dataKey="ms"
              stroke="#2be4ac"
              strokeWidth={2.3}
              type="monotone"
              fill={"url(#" + glow + ")"}
              dot={rows.length === 1}
              activeDot={{ r: 4 }}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}
export function Overview({ rows, count, go }: { rows: Entry[]; count: number; go: (path: string) => void }) {
  const [filter, choose] = useState("All runs");
  const [expanded, expand] = useState(false);
  const selected = rows.filter(
    (r) =>
      filter === "All runs" || (filter === "Reference" ? r.source === "Reference" : r.source !== "Reference"),
  );
  const s = stats(selected);
  const cards = [
    [Box, "Workflows", count, "In your library", "green"],
    [Activity, "Executions", s.n, s.completed + " completed", "blue"],
    [Cpu, "Model calls", s.calls, "Across executions", "purple"],
    [
      Timer,
      "Median latency",
      s.n ? fmt(s.median) : "—",
      s.n ? "p95  ·  " + fmt(s.p95) + " ms" : "No timings",
      "gold",
    ],
  ] as const;
  return (
    <>
      <Head
        title="Dashboard"
        sub={
          selected.filter((r) => r.source === "Reference").length +
          " reference runs · " +
          selected.filter((r) => r.source !== "Reference").length +
          " session runs in view"
        }
      >
        <label className="filter">
          <Clock3 />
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
      <div className="metrics">
        {cards.map(([Icon, label, val, note, color]) => (
          <article key={label}>
            <div className="row">
              <span className={"tile " + color}>
                <Icon />
              </span>
              {label}
            </div>
            <strong>
              {val}
              {label === "Median latency" && s.n > 0 && <small> ms</small>}
            </strong>
            <span>{note}</span>
          </article>
        ))}
      </div>
      <div className="charts">
        <article>
          <div className="bar">
            <h2>Execution latency</h2>
            <div className="legend">
              <i />
              Latency <i className="dashed" />
              p95
            </div>
          </div>
          <Latency rows={selected} />
        </article>
        <article>
          <div className="bar">
            <h2>Run outcomes</h2>
            <ShieldCheck className="muted" size={18} />
          </div>
          <div className="outcomes">
            <div className="ring">
              <svg viewBox="0 0 120 120">
                <circle cx="60" cy="60" r="51" fill="none" stroke="#282e36" strokeWidth="11" />
                {[
                  [s.completed, 0, "#32dcac"],
                  [s.guarded, s.completed, "#ffb658"],
                  [s.other, s.completed + s.guarded, "#f37985"],
                ].map(
                  ([n, start, color]) =>
                    Number(n) > 0 && (
                      <circle
                        key={color}
                        cx="60"
                        cy="60"
                        r="51"
                        fill="none"
                        stroke={String(color)}
                        strokeWidth="11"
                        pathLength={100}
                        strokeDasharray={
                          Math.max(0.15, (Number(n) / s.n) * 100 - (n === s.n ? 0 : 0.9)) + " 100"
                        }
                        strokeDashoffset={(-Number(start) / s.n) * 100}
                      />
                    ),
                )}
              </svg>
              <div>
                <b>{s.n ? s.rate + "%" : "—"}</b>Completion
              </div>
            </div>
            <div className="keys">
              {["Completed", "Guarded", "Other"].map((label, i) => (
                <div key={label}>
                  <i />
                  {label}
                  <code>{[s.completed, s.guarded, s.other][i]}</code>
                </div>
              ))}
            </div>
          </div>
        </article>
      </div>
      <article>
        <div className="bar">
          <h2>Recent executions</h2>
          {selected.length > 5 && (
            <button className="link accent" onClick={() => expand(!expanded)}>
              {expanded ? "Show less" : "View all"}
              <ArrowRight />
            </button>
          )}
        </div>
        <History
          rows={selected
            .slice()
            .reverse()
            .slice(0, expanded ? undefined : 5)}
        />
      </article>
      <div className="foot">
        {filter !== "This session"
          ? "Includes measured guesthouse reference runs · " + sourceLabel + " · "
          : ""}
        Session runs stay in this tab.
      </div>
    </>
  );
}
