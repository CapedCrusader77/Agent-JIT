import { useMemo, useState } from "react";
import {
  ArrowUpDown,
  Bot,
  ChevronRight,
  Clock3,
  Download,
  ListFilter,
  Radio,
  Search,
  ShieldCheck,
  Workflow,
  X,
  Braces,
  CircleDot,
} from "lucide-react";
import { importTrace } from "../packages/trace-recorder";
import { clock, download, fmt, type Recording } from "./model";
import { Empty, Head, Json, Status } from "./overview";
import { FileButton } from "./tools";
import { CompareTraces } from "./trace-comparison";
import {
  defaultFilters,
  findTraces,
  kindLabels,
  operation,
  receipt,
  reportedTokens,
  siteName,
  toolsIn,
  type Filters,
  type Match,
  type Span,
  type Trace,
} from "./trace-data";

function TraceFilters({
  records,
  filters,
  change,
}: {
  records: Recording[];
  filters: Filters;
  change: (patch: Partial<Filters>) => void;
}) {
  const unique = (values: string[]) => [...new Set(values)].sort();
  const sites = unique(records.map((r) => r.trace.origin));
  const sources = unique(records.map((r) => r.source));
  const tools = unique(records.flatMap((r) => toolsIn(r.trace).map((s) => s.name)));
  const count = (["site", "source", "tool", "status", "consent"] as const).filter((k) => filters[k]).length;
  const [expanded, toggle] = useState(false);
  return (
    <div className="trace-filters">
      <div className="row">
        <label className="search">
          <Search />
          <input
            type="search"
            aria-label="Search traces"
            placeholder="Search IDs, tools, origins or recorded values"
            maxLength={160}
            value={filters.query}
            onChange={(e) => change({ query: e.target.value })}
          />
        </label>
        <button
          aria-label="Filters"
          aria-expanded={expanded}
          aria-controls="trace-options"
          onClick={() => toggle(!expanded)}
        >
          <ListFilter />
          Filters{count ? " · " + count : ""}
        </button>
        {(filters.query || count > 0) && (
          <button className="link more" onClick={() => change(defaultFilters)}>
            <X />
            Clear filters
          </button>
        )}
      </div>
      <div id="trace-options" hidden={!expanded}>
        <label>
          Trace status
          <select value={filters.status} onChange={(e) => change({ status: e.target.value })}>
            <option value="">All statuses</option>
            <option value="ok">OK</option>
            <option value="error">Error</option>
          </select>
        </label>
        <label>
          Origin
          <select value={filters.site} onChange={(e) => change({ site: e.target.value })}>
            <option value="">All sites</option>
            {sites.map((s) => (
              <option key={s} value={s}>
                {siteName(s)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Source
          <select value={filters.source} onChange={(e) => change({ source: e.target.value })}>
            <option value="">All sources</option>
            {sources.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label>
          Tool
          <select value={filters.tool} onChange={(e) => change({ tool: e.target.value })}>
            <option value="">All tools</option>
            {tools.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <label>
          Consent
          <select value={filters.consent} onChange={(e) => change({ consent: e.target.value })}>
            <option value="">All decisions</option>
            <option value="any">With events</option>
            <option value="none">No events</option>
            <option value="allow">Allow</option>
            <option value="always">Always</option>
            <option value="decline">Decline</option>
            <option value="invalid">Invalid</option>
          </select>
        </label>
      </div>
    </div>
  );
}

function TurnList({
  matches,
  selected,
  total,
  choose,
  sort,
  order,
}: {
  matches: Match[];
  selected?: Recording;
  total: number;
  choose: (id: string) => void;
  sort: string;
  order: (sort: string) => void;
}) {
  return (
    <article className="turn-list">
      <div className="bar wrap">
        <h2>Recorded turns</h2>
        <small aria-live="polite">
          {matches.length} of {total}
        </small>
      </div>
      <label className="trace-sort row">
        <ArrowUpDown />
        <select aria-label="Sort traces" value={sort} onChange={(e) => order(e.target.value)}>
          <option value="recorded">Recording order</option>
          <option value="recent">Newest first</option>
          <option value="slow">Longest duration</option>
          <option value="calls">Most model calls</option>
        </select>
      </label>
      <div className="scroller">
        {matches.map(({ record }) => {
          const { trace: t, source } = record;
          return (
            <button
              key={t.executionId}
              aria-pressed={selected === record}
              className={"turn" + (selected === record ? " active" : "")}
              onClick={() => choose(t.executionId)}
            >
              <span className="row between">
                <span className="row">
                  <i className={t.status} />
                  <code>{t.executionId.slice(0, 8)}</code>
                </span>
                <code>{fmt(t.durationMs)} ms</code>
              </span>
              <small>
                {siteName(t.origin)} · {clock(t.startedAt)} · {t.status}
              </small>
              <small>{source}</small>
            </button>
          );
        })}
      </div>
    </article>
  );
}

function Decisions({ trace }: { trace: Trace }) {
  return (
    <details className="trace-decisions">
      <summary>Consent decisions ({trace.consent.length})</summary>
      {trace.consent.length ? (
        trace.consent.map((event, i) => (
          <div className="row wrap" key={i}>
            <ShieldCheck />
            <code>+{fmt(event.atMs)} ms</code>
            <b>{event.kind}</b>
            <code>{event.origin}</code>
            <strong className={["decline", "invalid"].includes(event.decision) ? "bad" : ""}>
              {event.decision}
            </strong>
          </div>
        ))
      ) : (
        <p>No consent events were recorded for this turn.</p>
      )}
    </details>
  );
}

function SpanDetails({ trace, span, jump }: { trace: Trace; span: Span; jump: (id: string) => void }) {
  const [raw, showRaw] = useState(false);
  const data = receipt(span);
  const parent = trace.spans.find((s) => s.id === span.parent);
  const children = trace.spans.filter((s) => s.parent === span.id);
  return (
    <article className="span-info">
      <div className="bar wrap">
        <div className="row wrap">
          <h2>Span {span.id}</h2>
          <code>{operation(span)}</code>
        </div>
        <button
          className="compare-button"
          aria-pressed={raw}
          aria-controls="span-json"
          onClick={() => showRaw(!raw)}
        >
          <Braces />
          {raw ? "Details" : "Raw JSON"}
        </button>
      </div>
      <div className="pad stack">
        <dl className="span-facts">
          <div>
            <dt>Status</dt>
            <dd className={span.status === "ok" ? "" : "warn"}>{span.status}</dd>
          </div>
          <div>
            <dt>Start</dt>
            <dd>+{fmt(span.startMs)} ms</dd>
          </div>
          <div>
            <dt>Duration</dt>
            <dd>{fmt(span.durationMs)} ms</dd>
          </div>
          <div>
            <dt>End</dt>
            <dd>+{fmt(span.startMs + span.durationMs)} ms</dd>
          </div>
        </dl>
        <div className="span-links">
          <small>Origin</small>
          <code>{span.origin}</code>
          <small>Parent</small>
          {parent ? (
            <button className="link more" onClick={() => jump(parent.id)}>
              {parent.id} · {operation(parent)}
              <ChevronRight />
            </button>
          ) : (
            <code>{span.parent} · Turn root</code>
          )}
          {children.length > 0 && (
            <>
              <small>Children</small>
              <div className="row wrap">
                {children.map((child) => (
                  <button className="link more" key={child.id} onClick={() => jump(child.id)}>
                    {child.id} · {operation(child)}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
        {!raw && (
          <>
            {span.kind === "tool" && (
              <>
                <div className="row between wrap">
                  <h3>Tool receipt</h3>
                  <code>{span.outcome}</code>
                </div>
                {data ? (
                  <>
                    <dl className="span-args">
                      {Object.entries(data.args).map(([key, value]) => (
                        <div key={key}>
                          <dt>{key}</dt>
                          <dd>{String(value)}</dd>
                        </div>
                      ))}
                    </dl>
                    <section>
                      <h3>Recorded response</h3>
                      <Json data={data.result} />
                    </section>
                    {"toolSchemaVersion" in data && <small>Schema · {data.toolSchemaVersion}</small>}
                  </>
                ) : (
                  <small>No reviewed arguments or response were retained for this tool.</small>
                )}
              </>
            )}
            {span.kind === "model_call" && (
              <>
                <div className="row between wrap">
                  <h3>Model call</h3>
                  <small>
                    {span.mock === null
                      ? "Provider type unknown"
                      : span.mock
                        ? "Scripted response"
                        : "Non-mock response"}
                  </small>
                </div>
                <dl className="span-args">
                  <div>
                    <dt>HTTP status</dt>
                    <dd>{span.httpStatus ?? "—"}</dd>
                  </div>
                  <div>
                    <dt>Prompt tokens</dt>
                    <dd>{span.usage?.prompt_tokens ?? "—"}</dd>
                  </div>
                  <div>
                    <dt>Completion tokens</dt>
                    <dd>{span.usage?.completion_tokens ?? "—"}</dd>
                  </div>
                  <div>
                    <dt>Total tokens</dt>
                    <dd>{span.usage?.total_tokens ?? "—"}</dd>
                  </div>
                </dl>
                <small>Only reported usage is shown. Prompts and model text are excluded.</small>
              </>
            )}
            {span.kind !== "model_call" && span.kind !== "tool" && (
              <small>
                Parent and child links show call nesting. Compiler studio infers data dependencies.
              </small>
            )}
          </>
        )}
        <section id="span-json" hidden={!raw} aria-label="Recorded span JSON">
          <Json data={span} />
        </section>
      </div>
    </article>
  );
}

const kinds = ["tool", "model_call", "agent", "remote_call", "remote_fetch"] as const;
function Timeline({ match }: { match: Match }) {
  const { trace, source } = match.record;
  const [selected, select] = useState("");
  const [kind, setKind] = useState("");
  const [status, setStatus] = useState("");
  const [full, showAll] = useState(false);
  const pool = full ? trace.spans : match.spans;
  const visible = pool.filter((s) => (!kind || s.kind === kind) && (!status || s.status === status));
  const active =
    visible.find((s) => s.id === selected) ?? visible.find((s) => s.kind === "tool") ?? visible[0];
  const tokens = reportedTokens(trace);
  function clear() {
    setKind("");
    setStatus("");
    select("");
  }
  function jump(id: string) {
    showAll(true);
    setKind("");
    setStatus("");
    select(id);
  }
  const restricted = match.spans.length !== trace.spans.length;
  return (
    <div className="stack trace-detail">
      <article>
        <div className="bar wrap">
          <div className="row">
            <h2>Execution timeline</h2>
            <Status status={trace.status} />
          </div>
          <button className="compare-button" onClick={() => download(trace.executionId + ".trace", trace)}>
            <Download />
            Export
          </button>
        </div>
        <div className="pad trace-summary">
          <small className="trace-meta">
            {source} · {new Date(trace.startedAt).toLocaleString()} · {trace.origin}
          </small>
          <code className="execution-id">{trace.executionId}</code>
          <div className="row wrap trace-counts">
            <span>
              <Clock3 />
              {fmt(trace.durationMs)} ms
            </span>
            <span>
              <Workflow />
              {toolsIn(trace).length} tool calls
            </span>
            <span>
              <Bot />
              {trace.modelCallCount} model calls
            </span>
            <span>
              <CircleDot />
              {tokens === undefined ? "Tokens unavailable" : tokens + " tokens"}
            </span>
          </div>
        </div>
        <div className="span-controls row wrap">
          <select
            aria-label="Span type"
            value={kind}
            onChange={(e) => {
              setKind(e.target.value);
              select("");
            }}
          >
            <option value="">All span types</option>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {kindLabels[k]}
              </option>
            ))}
          </select>
          <select
            aria-label="Span status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              select("");
            }}
          >
            <option value="">All statuses</option>
            <option value="ok">OK</option>
            <option value="error">Error</option>
            <option value="steered">Steered</option>
          </select>
          <small>
            {visible.length} of {trace.spans.length} spans
          </small>
          {restricted && (
            <button
              className="link more"
              onClick={() => {
                clear();
                showAll(!full);
              }}
            >
              {full ? "Show matches" : "Show full trace"}
            </button>
          )}
        </div>
        <div className="scroller span-list">
          {visible.map((s) => {
            const total = trace.durationMs || 1;
            const start = Math.min(100, (100 * s.startMs) / total);
            return (
              <button
                className={"span" + (active === s ? " active" : "")}
                key={s.id}
                aria-pressed={active === s}
                title={s.id + " · " + s.status + " · starts at " + fmt(s.startMs) + " ms"}
                onClick={() => select(s.id)}
              >
                <span className="op">
                  <code>{operation(s)}</code>
                  <small>
                    {s.id} · {s.status}
                    {s.kind === "tool" && " · " + s.outcome}
                  </small>
                </span>
                <span className={"track " + s.kind + " " + s.status}>
                  <i
                    style={{
                      left: "min(" + start + "%, calc(100% - 2px))",
                      width: Math.min(100 - start, (100 * s.durationMs) / total) + "%",
                    }}
                  />
                </span>
                <code>{fmt(s.durationMs)} ms</code>
              </button>
            );
          })}
        </div>
        {!visible.length && (
          <Empty>
            {pool.length ? (
              <>
                No matching spans.{" "}
                <button className="link more" onClick={clear}>
                  Clear span filters
                </button>
              </>
            ) : (
              "No spans were recorded for this turn."
            )}
          </Empty>
        )}
        <Decisions trace={trace} />
      </article>
      {active && <SpanDetails key={active.id} trace={trace} span={active} jump={jump} />}
    </div>
  );
}

export function Inspector({
  records,
  add,
  open,
}: {
  records: Recording[];
  add: (r: Recording) => void;
  open: () => void;
}) {
  const [id, set] = useState("");
  const [filters, update] = useState(defaultFilters);
  const matches = useMemo(() => findTraces(records, filters), [records, filters]);
  const match = matches.find((r) => r.record.trace.executionId === id) ?? matches[0];
  function change(patch: Partial<Filters>) {
    update((prev) => ({ ...prev, ...patch }));
  }
  return (
    <>
      <Head title="Trace inspector" sub="Explore recorded turns, follow nested calls and compare traces.">
        <CompareTraces records={matches.map((m) => m.record)} selected={match?.record} />
        <FileButton
          label="Import trace"
          read={async (text) => {
            const trace = importTrace(text);
            add({ trace, source: "Imported · provenance unverified" });
            update(defaultFilters);
            set(trace.executionId);
          }}
        />
        <button
          className="primary"
          onClick={() => {
            set("");
            update(defaultFilters);
            open();
          }}
        >
          <Radio />
          Record trace
        </button>
      </Head>
      <TraceFilters records={records} filters={filters} change={change} />
      {match ? (
        <div className="split narrow trace-workspace">
          <TurnList
            matches={matches}
            total={records.length}
            selected={match.record}
            choose={set}
            sort={filters.sort}
            order={(sort) => change({ sort })}
          />
          <Timeline
            match={match}
            key={JSON.stringify([match.record.trace.executionId, filters.query, filters.tool])}
          />
        </div>
      ) : (
        <article>
          <Empty>
            {records.length ? (
              <>
                No matching traces.{" "}
                <button className="link more" onClick={() => update(defaultFilters)}>
                  Reset search
                </button>
              </>
            ) : (
              "Record or import a trace to inspect it."
            )}
          </Empty>
        </article>
      )}
    </>
  );
}
