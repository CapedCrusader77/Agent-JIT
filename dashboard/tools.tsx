import { useState } from "react";
import {
  ChevronRight,
  Download,
  Play,
  ScanLine,
  ShieldCheck,
  Trash2,
  Upload,
  GitBranch,
  CircleStop,
} from "lucide-react";
import { importTrace } from "../packages/trace-recorder";
import { importWorkflow, resolveArgs } from "../packages/workflow-ir";
import {
  buildInput,
  clock,
  download,
  fields,
  fmt,
  type Entry,
  type Host,
  type Recording,
  type Saved,
} from "./model";
import { Empty, Head, Json, Status } from "./overview";

export function FileButton({
  label,
  read,
}: {
  label: string;
  read: (text: string, name: string) => Promise<void>;
}) {
  const [error, set] = useState("");
  return (
    <div>
      <label className="button file">
        <Upload />
        {label}
        <input
          type="file"
          aria-label={label}
          accept=".json,application/json"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            set("");
            try {
              if (file.size > 524288) throw Error();
              await read(await file.text(), file.name);
            } catch {
              set("Import failed. Check file size, schema and version.");
            }
          }}
        />
      </label>
      {error && (
        <small className="error" role="alert">
          {error}
        </small>
      )}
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
  const [span, select] = useState("");
  const item = records.find((r) => r.trace.executionId === id) ?? records[0];
  const trace = item?.trace;
  const active =
    trace?.spans.find((s) => s.id === span) ?? trace?.spans.find((s) => s.kind === "tool") ?? trace?.spans[0];
  return (
    <>
      <Head title="Trace inspector" sub="Explore agent turns and individual call spans.">
        <FileButton
          label="Import trace"
          read={async (text) => {
            const trace = importTrace(text);
            add({ trace, source: "Imported" });
            set(trace.executionId);
            select("");
          }}
        />
        <button className="primary" onClick={open}>
          <ScanLine />
          Record trace
        </button>
      </Head>
      <div className="split narrow">
        <article>
          <div className="bar">
            <h2>Recorded turns</h2>
            <code>{records.length}</code>
          </div>
          <div className="scroller">
            {records.map((r) => (
              <button
                key={r.trace.executionId}
                className={"turn " + (item === r ? "active" : "")}
                onClick={() => {
                  set(r.trace.executionId);
                  select("");
                }}
              >
                <div>
                  <code>{r.trace.executionId.slice(0, 8)}</code> · {clock(r.trace.startedAt)}
                  <small>
                    {r.source} · {fmt(r.trace.durationMs)} ms
                  </small>
                </div>
                <ChevronRight />
              </button>
            ))}
          </div>
        </article>
        {trace ? (
          <div className="stack">
            <article>
              <div className="bar">
                <h2>Execution timeline</h2>
                <button onClick={() => download(trace.executionId + ".trace", trace)}>
                  <Download />
                  Export
                </button>
              </div>
              <div className="pad row wrap">
                <Status status={trace.status} />
                <code>{trace.modelCallCount} model calls</code>
                <code>{fmt(trace.durationMs)} ms</code>
                <code>{trace.origin}</code>
              </div>
              {trace.spans.map((s) => (
                <button
                  className={"span " + (active === s ? "active" : "")}
                  key={s.id}
                  onClick={() => select(s.id)}
                >
                  <code>{s.kind === "tool" ? s.name : s.kind}</code>
                  <span className={"track " + s.kind}>
                    <i
                      style={{
                        left: (100 * s.startMs) / (trace.durationMs || 1) + "%",
                        width: (100 * s.durationMs) / (trace.durationMs || 1) + "%",
                      }}
                    />
                  </span>
                  <code>{fmt(s.durationMs)} ms</code>
                </button>
              ))}
              <details className="pad">
                <summary>Consent decisions ({trace.consent.length})</summary>
                {trace.consent.length ? (
                  <Json data={trace.consent} />
                ) : (
                  <p>No consent events were recorded for this turn.</p>
                )}
              </details>
            </article>
            {active && (
              <article>
                <div className="bar">
                  <h2>Span {active.id}</h2>
                  <code>Parent {active.parent}</code>
                </div>
                <div className="pad">
                  <Json data={active} />
                  <p>Parent IDs show call nesting. Data dependencies are inferred in Compiler studio.</p>
                </div>
              </article>
            )}
          </div>
        ) : (
          <Empty>Record or import a trace.</Empty>
        )}
      </div>
    </>
  );
}

export function Library({
  items,
  save,
  remove,
  run,
}: {
  items: Saved[];
  save: (name: string, w: Saved["workflow"]) => Promise<void>;
  remove: (item: Saved) => void;
  run: (item: Saved) => void;
}) {
  const [query, set] = useState("");
  const shown = items.filter((s) => s.name.toLowerCase().includes(query.toLowerCase()));
  return (
    <>
      <Head title="Workflow library" sub="Inspect and manage programs saved in this browser.">
        <FileButton
          label="Import workflow"
          read={async (text, name) =>
            save(name.replace(/\.json$/, "").slice(0, 60) || "Imported", importWorkflow(text))
          }
        />
      </Head>
      <input
        type="search"
        placeholder="Search workflows"
        aria-label="Search workflows"
        value={query}
        onChange={(e) => set(e.target.value)}
      />
      {shown.map((s) => (
        <article key={s.id}>
          <div className="bar wrap">
            <div>
              <h2>
                <GitBranch />
                {s.name}
              </h2>
              <small>
                {s.at ? new Date(s.at).toLocaleString() : "Bundled program"} · {s.workflow.steps.length} steps
                · IR v{s.workflow.version}
              </small>
            </div>
            <div className="actions">
              {s.at > 0 && (
                <button
                  className="icon"
                  aria-label="Remove"
                  onClick={() => {
                    if (confirm("Remove this saved workflow?")) remove(s);
                  }}
                >
                  <Trash2 />
                </button>
              )}
              <button onClick={() => download("workflow", s.workflow)}>
                <Download />
                Export
              </button>
              <button className="primary" onClick={() => run(s)}>
                <Play />
                Open runner
              </button>
            </div>
          </div>
          <details className="pad">
            <summary>Inspect JSON IR</summary>
            <Json data={s.workflow} />
          </details>
        </article>
      ))}
      {!shown.length && <Empty>No matching programs.</Empty>}
    </>
  );
}

export function Runner({
  items,
  chosen,
  choose,
  host,
  append,
  review,
}: {
  items: Saved[];
  chosen: Saved;
  choose: (s: Saved) => void;
  host?: Host;
  append: (entry: Entry) => void;
  review: (open: boolean) => void;
}) {
  const defs = fields(chosen.workflow);
  const [values, setValues] = useState(() => defs.map((f) => f.value));
  const [form, setForm] = useState(false);
  const [help, setHelp] = useState(false);
  const [current, set] = useState<Entry>();
  const [error, fail] = useState("");
  const [pending, wait] = useState<AbortController>();
  async function execute() {
    const controller = new AbortController();
    fail("");
    set(undefined);
    wait(controller);
    try {
      const input = buildInput(defs, values);
      resolveArgs(chosen.workflow.steps[0].args, input);
      if (form) review(true);
      const at = Date.now();
      const report = await host!.run(chosen.workflow, input, {
        signal: controller.signal,
        prepareForm: form,
        offerFallback: help,
      });
      const entry: Entry = { at, input, report, name: chosen.name, source: "Runner" };
      append(entry);
      set(entry);
    } catch {
      fail("Check your input dates and guest count, then verify the guesthouse is available.");
    } finally {
      wait(undefined);
      if (form) review(false);
    }
  }
  const result = current?.report;
  return (
    <>
      <Head title="Workflow runner" sub="Execute a validated workflow against the mounted guesthouse." />
      <div className="split">
        <article>
          <div className="bar">
            <h2>Configuration</h2>
            <code>IR v1</code>
          </div>
          <form
            className="pad stack"
            onSubmit={(e) => {
              e.preventDefault();
              void execute();
            }}
          >
            <label>
              Workflow
              <select
                disabled={!!pending}
                value={chosen.id}
                onChange={(e) => choose(items.find((i) => i.id === e.target.value)!)}
              >
                {items.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))}
              </select>
            </label>
            {defs.map((f, i) => (
              <label key={i}>
                {f.path.join(".")}
                <input
                  type={f.type}
                  min={f.type === "number" ? 1 : undefined}
                  max={f.max}
                  required
                  disabled={!!pending}
                  value={values[i]}
                  onChange={(e) => setValues(values.map((v, j) => (i === j ? e.target.value : v)))}
                />
              </label>
            ))}
            <label className="row">
              <input
                type="checkbox"
                disabled={!!pending}
                checked={help}
                onChange={(e) => setHelp(e.target.checked)}
              />
              Offer model advice after a guard failure
            </label>
            {chosen.workflow.steps.length === 5 && (
              <label className="row">
                <input
                  type="checkbox"
                  disabled={!!pending}
                  checked={form}
                  onChange={(e) => setForm(e.target.checked)}
                />
                Review filling the booking form
              </label>
            )}
            <p>Both options require separate approval. No booking is placed.</p>
            {pending ? (
              <button type="button" onClick={() => pending.abort()}>
                <CircleStop />
                Cancel execution
              </button>
            ) : (
              <button className="primary" disabled={!host}>
                <Play />
                Run workflow
              </button>
            )}
            {error && (
              <div role="alert" className="error">
                {error}
              </div>
            )}
          </form>
        </article>
        <div className="stack">
          <article>
            <div className="bar">
              <h2>Execution output</h2>
              <ShieldCheck size={17} />
            </div>
            {result ? (
              <div className="pad stack" role="status">
                <div className="row wrap">
                  <Status status={result.status} />
                  <code>{fmt(result.durationMs)} ms</code>
                  <code>{result.modelCallCount} model calls</code>
                </div>
                {result.message}
                {result.advice && <p>{result.advice}</p>}
                {result.output && <Json data={result.output} />}
                <details>
                  <summary>Execution log</summary>
                  <Json data={result.events} />
                </details>
                <button onClick={() => download("execution", current)}>
                  <Download />
                  Export report
                </button>
              </div>
            ) : (
              <Empty>
                {pending
                  ? "Running…"
                  : host
                    ? "Ready to execute on Tidewhistle Guesthouse."
                    : "Waiting for the runtime…"}
              </Empty>
            )}
          </article>
          <article>
            <div className="bar">
              <h2>Program</h2>
              <code>{chosen.workflow.steps.length} steps</code>
            </div>
            <div className="pad stack">
              {chosen.workflow.steps.map((s, i) => (
                <code key={i}>
                  0{i + 1}　{s.op}　{"tool" in s ? s.tool : "from" in s ? s.from : ""}
                </code>
              ))}
              <details>
                <summary>Review workflow JSON</summary>
                <Json data={chosen.workflow} />
              </details>
            </div>
          </article>
        </div>
      </div>
    </>
  );
}
