import { useEffect, useState } from "react";
import { guesthouse, tours, pizza } from "../packages/trace-recorder";
import { Presets } from "./presets";
import { checkInputs, hasInputs } from "./run-data";
import { demoCatalog } from "../packages/schema-compiler/catalog";
import type { Grant } from "../packages/schema-compiler/report";
import type { RunReport } from "../packages/runtime/session";
import {
  buildInput,
  download,
  fields,
  original,
  fmt,
  type Entry,
  type Host,
  type Saved,
} from "./model";
import { Empty, Head, Json, Status } from "./overview";
import { GovernancePanel } from "./governance";
import { currentSeal, demoReview, sealMatches, type Governance } from "./governance-data";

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

export function Runner({
  items,
  chosen,
  initial,
  choose,
  host,
  runSchema,
  append,
  review,
  updateGovernance,
  openCandidate,
}: {
  items: Saved[];
  chosen: Saved;
  initial?: Entry;
  choose: (s: Saved) => void;
  host?: Host;
  runSchema: (program: unknown, input: unknown, grants: Grant[], signal: AbortSignal) => Promise<RunReport>;
  append: (entry: Entry) => void;
  review: (open: boolean) => void;
  updateGovernance: (item: Saved, governance: Governance) => Promise<void>;
  openCandidate: (item: Saved) => void;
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
  const [governanceBusy, setGovernanceBusy] = useState(false);
  const [sealState, setSealState] = useState<"checking" | "current" | "review">("checking");
  const [reviewedContracts, setReviewedContracts] = useState(false);
  const [contractDetails, setContractDetails] = useState<unknown>();
  useEffect(() => {
    let active = true;
    setSealState("checking"); setReviewedContracts(false);
    if (chosen.workflow.version === 2) {
      void sealMatches(chosen.workflow, chosen.governance?.seal).then(ok => { if (active) setSealState(ok ? "current" : "review"); });
      void demoReview().then(value => { if (active) setContractDetails(value); }).catch(() => {});
    }
    return () => { active = false; };
  }, [chosen.workflow, chosen.governance?.seal]);
  async function reviewContracts() {
    if (!reviewedContracts || chosen.workflow.version !== 2 || governanceBusy) return;
    setGovernanceBusy(true); fail("");
    try { await updateGovernance(chosen, { seal: await currentSeal(chosen.workflow) }); }
    catch { fail("Contract review failed. Check the workflow and registered tools."); }
    finally { setGovernanceBusy(false); }
  }
  function readInput() {
    if (dirty) throw new Error("Apply your JSON edits first.");
    const input = chosen.workflow.version === 1 ? buildInput(defs, values) : JSON.parse(rawInput);
    checkInputs(chosen, input);
    return input;
  }
  function load(input: unknown, source: string) {
    if (pending || governanceBusy) return;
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
    if (pending || governanceBusy) return;
    const controller = new AbortController();
    fail("");
    set(undefined);
    wait(controller);
    try {
      const input = readInput();
      if (chosen.workflow.version === 2 && (sealState !== "current" || !await sealMatches(chosen.workflow, chosen.governance?.seal)))
        throw new Error("Contract review required");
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
                disabled={!!pending || governanceBusy}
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
                <Presets workflow={chosen} read={readInput} disabled={!!pending || governanceBusy}
                  load={p => load(p.input, "preset “" + p.name + "”")} /> :
                <small>Save this draft in Compiler studio to create input presets.</small>
            ) : <small>This workflow takes no inputs.</small>}
            {loaded && <p className="review-note">Loaded {loaded}. Review inputs and permissions before running.</p>}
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
                  value={values[i]}
                  disabled={!!pending || governanceBusy}
                  onChange={(e) => {
                    setValues(values.map((v, j) => (i === j ? e.target.value : v)));
                    setLoaded(""); set(undefined); fail("");
                  }}
                />
              </label>
            ))}
            {chosen.workflow.version === 2 && (
              <>
                {sealState === "review" && <div className="stack">
                  <p role="status">This workflow requires a review of the current tool contracts.</p>
                  <details><summary>Review registered contracts</summary><Json data={contractDetails} /></details>
                  <label className="row"><input type="checkbox" checked={reviewedContracts}
                    onChange={e => setReviewedContracts(e.target.checked)} /> I reviewed the current contracts</label>
                  <button type="button" disabled={!reviewedContracts || governanceBusy} onClick={() => void reviewContracts()}>Seal reviewed workflow</button>
                </div>}
                {schemaFields.map(({ path, value }) => (
                  <label key={path.join(".")}>
                    {path.join(".")}
                    <input disabled={!!pending || governanceBusy || dirty} type={typeof value === "number" ? "number" :
                      typeof value === "boolean" ? "checkbox" : /^\d{4}-\d\d-\d\d$/.test(String(value)) ? "date" : "text"}
                      checked={typeof value === "boolean" ? value : undefined}
                      value={typeof value === "boolean" ? undefined : String(value)}
                      onChange={e => changeSchemaField(path, typeof value === "number" ? Number(e.target.value) :
                        typeof value === "boolean" ? e.target.checked : e.target.value)} />
                  </label>
                ))}
                <details>
                  <summary>Task input JSON</summary>
                  <textarea aria-label="Task input JSON" value={rawInput} disabled={!!pending || governanceBusy}
                    onChange={e => { setRawInput(e.target.value); setDirty(true); setLoaded(""); setApproved([]); set(undefined); }} />
                  <button type="button" disabled={!!pending || governanceBusy} onClick={() => {
                    try { load(JSON.parse(rawInput), "task JSON"); } catch { fail("Invalid task input JSON."); }
                  }}>Apply input fields</button>
                </details>
                {dirty && <small>Apply your JSON edits before approving reads.</small>}
                <fieldset>
                  <legend>Approve native reads for this run</legend>
                  {calls.map(c => (
                    <label className="row" key={c.i}>
                      <input type="checkbox" disabled={!!pending || governanceBusy || dirty || !c.origin} checked={approved.includes(c.i)}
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
              <button className="primary" disabled={chosen.workflow.version === 1 ? !host : dirty || governanceBusy || sealState !== "current" ||
                !calls.length || calls.some(c => !c.origin || !approved.includes(c.i) || (c.origin === guesthouse && !host))}>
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
          {chosen.workflow.version === 2 && sealState === "current" && <GovernancePanel chosen={chosen} items={items}
            input={readInput} inputRevision={rawInput + String(dirty)} execute={runSchema}
            update={updateGovernance} open={openCandidate} busy={governanceBusy || !!pending} onBusy={setGovernanceBusy} />}
          <article>
            <div className="bar">
              <h2>Execution output</h2>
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
                    Review rerun
                  </button>
                  <button onClick={() => download("execution", current)}>
                    Export report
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
