import { useState } from "react";
import { importTrace, guesthouse, tours, pizza } from "../packages/trace-recorder";
import { Download, Upload, Play, Radio, Trash2, ShieldCheck, RotateCcw } from "lucide-react";
import { Presets } from "./presets";
import { checkInputs, hasInputs } from "./run-data";
import { demoCatalog } from "../packages/schema-compiler/catalog";
import type { Grant } from "../packages/schema-compiler/report";
import type { RunReport } from "../packages/runtime/session";
import {
  buildInput,
  clock,
  download,
  fields,
  importProgram,
  original,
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
        <Upload/>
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
      <Head title="Trace inspector" sub="Select a turn to inspect its tool calls, timing and consent decisions.">
        <FileButton
          label="Import trace"
          read={async (text) => {
            const trace = importTrace(text);
            add({ trace, source: "Imported · provenance unverified" });
            set(trace.executionId);
            select("");
          }}
        />
        <button className="primary" onClick={open}>
          <Radio/>Record trace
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
                aria-pressed={item === r}
                onClick={() => {
                  set(r.trace.executionId);
                  select("");
                }}
              >
                <div>
                  <code>{r.trace.executionId.slice(0, 8)}</code> {clock(r.trace.startedAt)}
                  <small>
                    {r.source}, {fmt(r.trace.durationMs)} ms
                  </small>
                </div>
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
                  <Download/>Export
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
                  aria-pressed={active === s}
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
      <Head title="Workflow library" sub="Open a bundled program or a workflow saved in this browser.">
        <FileButton
          label="Import workflow"
          read={async (text, name) =>
            save(name.replace(/\.json$/, "").slice(0, 60) || "Imported", importProgram(text))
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
                {s.name}
              </h2>
              <small>
                {s.at ? new Date(s.at).toLocaleString() : "Bundled program"}, {s.workflow.steps.length} steps,
                IR v{s.workflow.version}
              </small>
            </div>
            <div className="actions">
              {s.at > 0 && (
                <button
                  onClick={() => {
                    if (confirm("Remove this saved workflow and its input presets?")) remove(s);
                  }}
                >
                  <Trash2/>Remove
                </button>
              )}
              <button onClick={() => download("workflow", s.workflow)}>
                <Download/>Export
              </button>
              <button className="primary" onClick={() => run(s)}>
                <Play/>Open runner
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
  initial,
  choose,
  host,
  runSchema,
  append,
  review,
}: {
  items: Saved[];
  chosen: Saved;
  initial?: Entry;
  choose: (s: Saved) => void;
  host?: Host;
  runSchema: (program: unknown, input: unknown, grants: Grant[], signal: AbortSignal) => Promise<RunReport>;
  append: (entry: Entry) => void;
  review: (open: boolean) => void;
}) {
  const defs = chosen.workflow.version === 1 ? fields(chosen.workflow) : [];
  const reuse = initial?.workflowId === chosen.id ? initial : undefined;
  const sample = reuse ? reuse.input : chosen.sampleInput;
  const [loaded, setLoaded] = useState(reuse ? "run " + reuse.report.executionId.slice(0, 8) : "");
  const [schemaInput, setSchemaInput] = useState<Record<string, unknown>>(() =>
    chosen.workflow.version === 2 && sample && typeof sample === "object" && !Array.isArray(sample)
      ? structuredClone(sample) as Record<string, unknown> : {});
  const [rawInput, setRawInput] = useState(() => JSON.stringify(schemaInput, null, 2));
  const [dirty, setDirty] = useState(false);
  const [approved, setApproved] = useState<number[]>([]);
  const calls = chosen.workflow.version === 2
    ? chosen.workflow.steps.flatMap((s, i) => s.op === "call" ? [{ tool: s.tool, i, origin: demoCatalog[s.tool]?.origin }] : []) : [];
  const schemaFields: { path: string[]; value: unknown }[] = [];
  const origin = chosen.workflow.version === 1 ? guesthouse : calls[0]?.origin;
  const site = origin === tours ? "Harbor Tours" : origin === pizza ? "Little Oven Pizza" :
    origin === guesthouse ? "Tidewhistle Guesthouse" : "Unknown site";
  function collect(value: unknown, path: string[]) {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      Object.entries(value).forEach(([k, v]) => collect(v, [...path, k]));
    } else if (path.length && ["string", "number", "boolean"].includes(typeof value)) schemaFields.push({ path, value });
  }
  collect(schemaInput, []);
  function changeSchemaField(path: string[], value: unknown) {
    const next = structuredClone(schemaInput);
    let cursor = next;
    for (const key of path.slice(0, -1)) cursor = cursor[key] as Record<string, unknown>;
    cursor[path.at(-1)!] = value;
    setSchemaInput(next); setRawInput(JSON.stringify(next, null, 2)); setApproved([]);
    setLoaded(""); set(undefined); fail("");
  }
  const [values, setValues] = useState(() =>
    reuse ? checkInputs(chosen, reuse.input) : defs.map(f => f.value));
  const [form, setForm] = useState(false);
  const [help, setHelp] = useState(false);
  const [current, set] = useState<Entry>();
  const [error, fail] = useState("");
  const [pending, wait] = useState<AbortController>();
  function readInput() {
    if (dirty) throw new Error("Apply your JSON edits first.");
    const input = chosen.workflow.version === 1 ? buildInput(defs, values) : JSON.parse(rawInput);
    checkInputs(chosen, input);
    return input;
  }
  function load(input: unknown, source: string) {
    if (pending) return;
    setApproved([]);
    setHelp(false);
    setForm(false);
    set(undefined);
    setLoaded("");
    try {
      const next = checkInputs(chosen, input);
      if (chosen.workflow.version === 1) setValues(next);
      else {
        setSchemaInput(structuredClone(input) as Record<string, unknown>);
        setRawInput(JSON.stringify(input, null, 2));
      }
      setDirty(false);
      setLoaded(source);
      fail("");
    } catch {
      fail("Cannot load these inputs. Check the workflow fields, types and limits.");
    }
  }
  async function execute() {
    if (pending) return;
    const controller = new AbortController();
    fail("");
    set(undefined);
    wait(controller);
    try {
      const input = readInput();
      if (chosen.workflow.version === 2 && (!calls.length || calls.some(c => !c.origin || !approved.includes(c.i))))
        throw new Error("Approve every reviewed read before running.");
      if (form && chosen.workflow.version === 1) review(true);
      const at = Date.now();
      const report = chosen.workflow.version === 2
        ? await runSchema(chosen.workflow, input, calls.map(c => ({ tool: c.tool, origin: c.origin! })), controller.signal)
        : await host!.run(chosen.workflow, input, {
        signal: controller.signal,
        prepareForm: form,
        offerFallback: help,
      });
      const entry: Entry = { at, input, report, workflowId: chosen.id, name: chosen.name, source: "Runner" };
      append(entry);
      set(entry);
      setLoaded("");
    } catch {
      fail("Check the input, required read approvals, and native site availability.");
    } finally {
      wait(undefined);
      setApproved([]);
      if (form) review(false);
    }
  }
  const result = current?.report;
  return (
    <>
      <Head title="Workflow runner" sub={"Target site · " + site} />
      <div className="split">
        <article>
          <div className="bar">
            <h2>Configuration</h2>
            <code>IR v{chosen.workflow.version}</code>
          </div>
          <div className="pad stack">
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
            {hasInputs(chosen) ? (
              chosen.id === original.id || chosen.at > 0 ?
                <Presets workflow={chosen} read={readInput} disabled={!!pending}
                  load={p => load(p.input, "preset “" + p.name + "”")} /> :
                <small>Save this draft in Compiler studio to create input presets.</small>
            ) : <small>This workflow takes no inputs.</small>}
            {loaded && <div className="review-note"><RotateCcw/> <span>Loaded {loaded}. Review inputs and permissions before running.</span></div>}
          </div>
          <form
            className="pad stack"
            onSubmit={(e) => {
              e.preventDefault();
              void execute();
            }}
          >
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
                  onChange={(e) => {
                    setValues(values.map((v, j) => (i === j ? e.target.value : v)));
                    setLoaded(""); set(undefined); fail("");
                  }}
                />
              </label>
            ))}
            {chosen.workflow.version === 2 && (
              <>
                {schemaFields.map(({ path, value }) => (
                  <label key={path.join(".")}>
                    {path.join(".")}
                    <input disabled={!!pending || dirty} type={typeof value === "number" ? "number" :
                      typeof value === "boolean" ? "checkbox" : /^\d{4}-\d\d-\d\d$/.test(String(value)) ? "date" : "text"}
                      checked={typeof value === "boolean" ? value : undefined}
                      value={typeof value === "boolean" ? undefined : String(value)}
                      onChange={e => changeSchemaField(path, typeof value === "number" ? Number(e.target.value) :
                        typeof value === "boolean" ? e.target.checked : e.target.value)} />
                  </label>
                ))}
                <details>
                  <summary>Task input JSON</summary>
                  <textarea aria-label="Task input JSON" value={rawInput} disabled={!!pending}
                    onChange={e => { setRawInput(e.target.value); setDirty(true); setLoaded(""); setApproved([]); set(undefined); }} />
                  <button type="button" disabled={!!pending} onClick={() => {
                    try { load(JSON.parse(rawInput), "task JSON"); } catch { fail("Invalid task input JSON."); }
                  }}>Apply input fields</button>
                </details>
                {dirty && <small>Apply your JSON edits before approving reads.</small>}
                <fieldset>
                  <legend>Approve native reads for this run</legend>
                  {calls.map(c => (
                    <label className="row" key={c.i}>
                      <input type="checkbox" disabled={!!pending || dirty || !c.origin} checked={approved.includes(c.i)}
                        onChange={e => setApproved(e.target.checked ? [...approved, c.i] : approved.filter(i => i !== c.i))} />
                      {c.tool} · {c.origin ?? "Unreviewed tool"}
                    </label>
                  ))}
                </fieldset>
              </>
            )}
            {chosen.workflow.version === 1 && <>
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
            </>}
            {pending ? (
              <button type="button" onClick={() => pending.abort()}>
                Cancel execution
              </button>
            ) : (
              <button className="primary" disabled={chosen.workflow.version === 1 ? !host : dirty ||
                !calls.length || calls.some(c => !c.origin || !approved.includes(c.i) || (c.origin === guesthouse && !host))}>
                <Play/>Run workflow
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
              <h2>Execution output</h2><ShieldCheck className="permission-icon"/>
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
                {result.schemaOutput !== undefined && <Json data={result.schemaOutput} />}
                <details>
                  <summary>Execution log</summary>
                  <Json data={result.events} />
                </details>
                <div className="row wrap">
                  <button onClick={() => {
                    load(current.input, "run " + result.executionId.slice(0, 8));
                    window.scrollTo(0, 0);
                  }}>
                    <RotateCcw/>Review rerun
                  </button>
                  <button onClick={() => download("execution", current)}>
                    <Download/>Export report
                  </button>
                </div>
              </div>
            ) : (
              <Empty>
                {pending
                  ? "Running…"
                  : origin === guesthouse && !host ? "Waiting for the runtime…"
                    : calls.some(c => !approved.includes(c.i)) ? "Approve each listed read to enable this run."
                    : "Ready to execute on " + site + "."}
              </Empty>
            )}
          </article>
          <article>
            <div className="bar">
              <h2>Program</h2>
              <code>{chosen.workflow.steps.length} steps</code>
            </div>
            <div className="pad stack">
              <ol className="program">
                {chosen.workflow.steps.map((s, i) => (
                  <li key={i}>
                    <code>{s.op}</code>
                    <code>{"tool" in s ? s.tool : "from" in s ? s.from : ""}</code>
                  </li>
                ))}
              </ol>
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
