import { useState } from "react";
import { Controls, ReactFlow, Position } from "@xyflow/react";
import {
  Workflow,
  CircleCheck,
  Play,
  Save,
  Download,
  BedDouble,
  Ship,
  Pizza,
  Route,
  CircleAlert,
  ArrowRight,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import type { Program } from "../packages/schema-compiler";
import {
  samplesFor,
  compileSamples,
  runnerInput,
  type Sample,
  type Issue,
  type Build,
  type Family,
  type Role,
} from "./studio-data";
import { download, fmt, type Recording } from "./model";
import { Head, Json } from "./overview";
import "@xyflow/react/dist/style.css";

function dataflow(program: Program) {
  const nodes: { id: string; kind: string }[] = [];
  const edges: { from: string; to: string; field: string }[] = [];
  const input = (path: string[]) => {
    const id = "input:" + JSON.stringify(path);
    if (!nodes.some((n) => n.id === id)) nodes.push({ id, kind: "input" });
    return id;
  };
  program.steps.forEach((step, i) => {
    const id = "step:" + i;
    if (step.op === "select")
      edges.push({ from: "step:" + step.call, to: id, field: step.list + "." + step.by });
    else
      for (const [name, b] of Object.entries(step.args)) {
        if (b.source === "input") edges.push({ from: input(b.path), to: id, field: name });
        if (b.source === "offset") {
          edges.push({ from: input(b.date), to: id, field: name + " date" });
          edges.push({ from: input(b.days), to: id, field: name + " days" });
        }
        if (b.source === "field")
          edges.push({ from: "step:" + b.selection, to: id, field: name + "." + b.field });
      }
    nodes.push({ id, kind: step.op });
  });
  return { nodes, edges };
}
export function Graph({ program }: { program: Program }) {
  const graph = dataflow(program);
  const [focus, select] = useState("step:0");
  const level = new Map<string, number>();
  for (const n of graph.nodes)
    level.set(
      n.id,
      Math.max(0, ...graph.edges.filter((e) => e.to === n.id).map((e) => 1 + level.get(e.from)!)),
    );
  const nodes = graph.nodes.map((n) => {
    const col = level.get(n.id)!;
    const peers = graph.nodes.filter((x) => level.get(x.id) === col);
    const text =
      n.kind === "input"
        ? JSON.parse(n.id.slice(6)).join(".")
        : program.steps[Number(n.id.slice(5))]?.op === "call"
          ? (program.steps[Number(n.id.slice(5))] as Extract<Program["steps"][number], { op: "call" }>).tool
          : n.id;
    return {
      id: n.id,
      position: { x: (peers.indexOf(n) - (peers.length - 1) / 2) * 200, y: col * 96 },
      sourcePosition: Position.Bottom,
      targetPosition: Position.Top,
      data: {
        label: (
          <>
            <small>{n.kind}</small>
            <b>{text}</b>
          </>
        ),
      },
      className: n.id === focus ? "focused" : "",
    };
  });
  const edges = graph.edges.map((e, i) => ({
    id: String(i),
    source: e.from,
    target: e.to,
    style: { stroke: e.from === focus || e.to === focus ? "var(--accent)" : "var(--edge)", strokeWidth: 1.5 },
  }));
  return (
    <>
      <div className="graph">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          fitView
          minZoom={0.2}
          nodesConnectable={false}
          nodesDraggable={false}
          onNodeClick={(_, n) => select(n.id)}
        >
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
      <div className="pad">
        <h3>Selected node: {focus}</h3>
        <Json
          data={{
            instruction: focus.startsWith("step:") ? program.steps[Number(focus.slice(5))] : undefined,
            dependencies: graph.edges.filter((e) => e.to === focus || e.from === focus),
          }}
        />
      </div>
    </>
  );
}
const guides = {
  guesthouse: {
    site: "Tidewhistle Guesthouse",
    short: "Guesthouse",
    icon: BedDouble,
    name: "Room selection",
    task: "Quote the cheapest available room",
    origin: "Scripted browser recordings",
    steps: [
      [
        "Search rooms",
        "Vary arrival, nights and party size. Compare the check-in and check-out dates in each search.",
      ],
      [
        "Select a room",
        "Follow the room ID from the search result to the quote. Which price rule explains the choices?",
      ],
      ["Verify the quote", "The held-out search and quote must match the predicted calls and final total."],
    ],
    note: "The runner reads fresh availability and prices. It makes no reservation.",
  },
  tours: {
    site: "Harbor Tours",
    short: "Harbor Tours",
    icon: Ship,
    name: "Lowest tour price",
    task: "Find the lowest-priced fitting tour",
    origin: "Local departure reads",
    steps: [
      [
        "Find departures",
        "Change the date and adult count across examples. The child and under-four counts stay at zero.",
      ],
      [
        "Compare total prices",
        "Inspect fitting departures. The observed goal is the ID of the tour with the lowest total price.",
      ],
      [
        "Check new dates",
        "The inferred selection must predict each held-out tour ID, including repeated departures of the same tour.",
      ],
    ],
    note: "The site checks capacity and pricing. It does not establish children’s age eligibility.",
  },
  pizza: {
    site: "Little Oven Pizza",
    short: "Pizza",
    icon: Pizza,
    name: "Cheapest pizza menu item",
    task: "Pick the cheapest menu item",
    origin: "Synthetic menu snapshots",
    steps: [
      ["Inspect the menu", "No task parameters are needed. Each example contains a different menu snapshot."],
      [
        "Follow price changes",
        "Compare item IDs and prices in cents. Notice when the cheapest item changes.",
      ],
      ["Test on unseen menus", "The inferred rule must select the expected item ID on each held-out menu."],
    ],
    note: "The runner requests a fresh menu read. It never changes the cart or places an order.",
  },
  traces: {
    site: "My traces",
    short: "Traces",
    icon: Route,
    name: "Recorded workflow",
    task: "Compile your own recordings",
    origin: "Session and scripted recordings",
    steps: [
      [
        "Choose related turns",
        "Use successful read-only turns from one site with the same tool sequence. Skip unrelated examples.",
      ],
      [
        "Enter original inputs",
        "Provide the structured task input for each selected turn. For Tours, enter the observed goal as JSON.",
      ],
      [
        "Reserve a holdout",
        "Use two or more training examples and at least one independent holdout. Imported traces have unverified provenance.",
      ],
    ],
    note: "Consent decisions cannot be compiled. Execution still requires fresh permissions.",
  },
};
const families = ["guesthouse", "tours", "pizza"] as const;
type Workspace = {
  rows: Sample[];
  name: string;
  build?: Build;
  issues?: Issue[];
  saved?: boolean;
  saveError?: string;
};

function Guide({ family }: { family: Family }) {
  const guide = guides[family];
  return (
    <article className="pad stack guide">
      <div className="row between wrap">
        <h2>Walkthrough</h2>
        <small>{guide.origin}</small>
      </div>
      <ol>
        {guide.steps.map(([title, detail], i) => (
          <li key={title}>
            <span>{i + 1}</span>
            <div>
              <h3>{title}</h3>
              <p>{detail}</p>
            </div>
          </li>
        ))}
      </ol>
      <div className="studio-note">
        <ShieldCheck />
        <span>{guide.note}</span>
      </div>
    </article>
  );
}

function sampleCalls(sample: Sample) {
  if (sample.example) return sample.example.calls;
  return sample.recording!.trace.spans.flatMap((s) =>
    s.kind === "tool"
      ? [{ tool: s.name, status: s.status, receipt: s.search ?? s.quote ?? s.departures }]
      : [],
  );
}

function SampleEditor({
  row,
  index,
  issue,
  update,
  disabled,
}: {
  row: Sample;
  index: number;
  issue?: Issue;
  update: (edit: Partial<Sample>) => void;
  disabled: boolean;
}) {
  const n = index + 1;
  const calls = sampleCalls(row);
  return (
    <div className={"sample " + row.role.toLowerCase() + (issue ? " invalid" : "")}>
      <div className="row between">
        <div>
          <h3>Example {n}</h3>
          <small>
            {row.source}
            {row.recording && (
              <>
                {" "}
                · <code>{row.id.slice(0, 8)}</code>
              </>
            )}
          </small>
        </div>
        <select
          id={"role-" + index}
          disabled={disabled}
          aria-label={"Role " + n}
          value={row.role}
          onChange={(e) => update({ role: e.target.value as Role })}
        >
          <option>Training</option>
          <option>Holdout</option>
          <option>Skip</option>
        </select>
      </div>
      {row.role !== "Skip" && (
        <>
          {row.example?.calls[0]?.tool === "website_get_restaurant_state" ? (
            <small className="no-parameters">No input parameters</small>
          ) : (
            <label>
              Task input
              <textarea
                id={"input-" + index}
                aria-label={"Task input " + n}
                spellCheck={false}
                aria-invalid={issue?.field === "input"}
                disabled={disabled}
                rows={Math.min(row.input.split("\n").length + 1, 6)}
                maxLength={4096}
                value={row.input}
                onChange={(e) => update({ input: e.target.value })}
              />
            </label>
          )}
          {row.goal !== undefined && (
            <label>
              Observed goal (JSON)
              <textarea
                id={"goal-" + index}
                aria-label={"Observed goal " + n}
                rows={1}
                spellCheck={false}
                maxLength={4096}
                aria-invalid={issue?.field === "goal"}
                disabled={disabled}
                placeholder={'"tour-id"'}
                value={row.goal}
                onChange={(e) => update({ goal: e.target.value })}
              />
            </label>
          )}
          <details className="receipt">
            <summary>Inspect {calls.length === 1 ? "1 tool call" : calls.length + " tool calls"}</summary>
            <Json data={calls} />
          </details>
        </>
      )}
      {issue && <small className="error">{issue.message}</small>}
    </div>
  );
}

function Diagnostics({ issues }: { issues: Issue[] }) {
  function focus(issue: Issue) {
    const target =
      document.getElementById(issue.field + "-" + issue.row) ?? document.getElementById("role-" + issue.row);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "center" });
  }
  return (
    <article className="pad stack diagnostics" role="alert">
      <h2 className="row">
        <CircleAlert />
        Compilation rejected
      </h2>
      {issues.map((issue, i) => (
        <div key={i}>
          <div className="row between wrap">
            <small>
              {issue.stage}
              {issue.row !== undefined && " · Example " + (issue.row + 1)}
            </small>
            {issue.row !== undefined && (
              <button className="link more" onClick={() => focus(issue)}>
                Review example {issue.row + 1}
                <ArrowRight />
              </button>
            )}
          </div>
          <h3>{issue.message}</h3>
          {issue.mismatch && (
            <dl className="mismatch">
              <div>
                <dt>Observed</dt>
                <dd>
                  <code>{JSON.stringify(issue.mismatch.observed)}</code>
                </dd>
              </div>
              <div>
                <dt>Predicted</dt>
                <dd>
                  <code>{JSON.stringify(issue.mismatch.predicted)}</code>
                </dd>
              </div>
            </dl>
          )}
          <p>{issue.hint}</p>
        </div>
      ))}
    </article>
  );
}

function Validation({ build, rows }: { build: Build; rows: Sample[] }) {
  const calls = build.holdouts.reduce((n, e) => n + e.calls.length, 0);
  return (
    <>
      <div className="row between">
        <h2 className="validation">
          <CircleCheck />
          Validation passed
        </h2>
        <code>{fmt(build.ms)} ms</code>
      </div>
      <div>
        {build.trainingCount} training · {build.holdouts.length} held out · {calls} structurally checked
        held-out calls
      </div>
      <details className="checks">
        <summary>Holdout results</summary>
        {build.holdouts.map((e) => (
          <div key={e.id}>
            <div className="row between wrap">
              <h3>Example {rows.findIndex((r) => r.id === e.id) + 1}</h3>
              <small className="validation">
                <CircleCheck />
                Calls and output matched
              </small>
            </div>
            <Json data={{ input: e.input, tools: e.calls.map((c) => c.tool), matchedOutput: e.output }} />
          </div>
        ))}
      </details>
    </>
  );
}

export default function Studio({
  records,
  save,
  run,
}: {
  records: Recording[];
  save: (name: string, w: Program, input?: unknown) => Promise<void>;
  run: (w: Program, input?: unknown) => void;
}) {
  const hasTraces = records.some((r) => r.source !== "Scripted test");
  const [family, choose] = useState<Family>(hasTraces ? "traces" : "guesthouse");
  const fresh = (id: Family): Workspace => ({ rows: samplesFor(id, records), name: guides[id].name });
  const [workspaces, setWorkspaces] = useState(() => ({
    guesthouse: fresh("guesthouse"),
    tours: fresh("tours"),
    pizza: fresh("pizza"),
    traces: fresh("traces"),
  }));
  // A captured turn updates only the user's trace set. Never transfer an
  // edited input or a role to a replacement recording with a reused ID.
  const [previousRecords, remember] = useState(records);
  if (records !== previousRecords) {
    const current = workspaces.traces;
    const byRecording = new Map(current.rows.map((row) => [row.recording, row]));
    const rows = samplesFor("traces", records).map((row) => byRecording.get(row.recording) ?? row);
    remember(records);
    setWorkspaces({ ...workspaces, traces: { name: current.name, rows } });
    choose("traces");
  }
  const [pending, setPending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [json, show] = useState(false);
  const busy = pending || saving;
  const { rows, name, build, issues, saved, saveError } = workspaces[family];
  const training = rows.filter((r) => r.role === "Training").length;
  const held = rows.filter((r) => r.role === "Holdout").length;
  function update(patch: Partial<Workspace>, id = family) {
    setWorkspaces((all) => ({ ...all, [id]: { ...all[id], ...patch } }));
  }
  function select(id: Family) {
    choose(id);
    show(false);
  }
  function edit(index: number, change: Partial<Sample>) {
    update({
      rows: rows.map((row, i) => (i === index ? { ...row, ...change } : row)),
      build: undefined,
      issues: undefined,
      saved: false,
      saveError: undefined,
    });
  }
  async function compile(id: Family) {
    select(id);
    setPending(true);
    update({ build: undefined, issues: undefined, saved: false, saveError: undefined }, id);
    try {
      const result = await compileSamples(workspaces[id].rows);
      update(result, id);
    } finally {
      setPending(false);
    }
  }
  async function persist() {
    if (!build || busy || saved) return;
    setSaving(true);
    try {
      await save(name, build.workflow, runnerInput(family, build.input));
      update({ saved: true, saveError: undefined });
    } catch {
      update({
        saveError:
          "Could not save to browser storage. Export the validated JSON or check storage access and try again.",
      });
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <Head
        title="Compiler studio"
        sub="Choose a guided example, inspect the evidence and validate a workflow."
      >
        {hasTraces && (
          <button
            aria-pressed={family === "traces"}
            className="trace-source"
            disabled={busy}
            onClick={() => select("traces")}
          >
            <Route />
            My traces
          </button>
        )}
        <button className="primary" onClick={() => compile(family)} disabled={busy}>
          <Workflow />
          {pending ? "Compiling…" : "Compile workflow"}
        </button>
      </Head>
      <div className="guide-cards" role="group" aria-label="Guided examples">
        {families.map((id) => {
          const { icon: Icon, site, task, short } = guides[id];
          return (
            <div key={id} className={"guide-choice " + id + (family === id ? " chosen" : "")}>
              <button
                className="guide-pick"
                aria-label={site}
                aria-pressed={family === id}
                disabled={busy}
                onClick={() => select(id)}
              >
                <span className="site-icon">
                  <Icon />
                </span>
                <span>
                  <b>{site}</b>
                  <small>{task}</small>
                </span>
              </button>
              <button
                className="icon quick-compile"
                disabled={busy}
                title={"Compile " + short + " example"}
                aria-label={"Compile " + short + " example"}
                onClick={() => compile(id)}
              >
                <Play />
              </button>
            </div>
          );
        })}
      </div>
      <div className="split studio-workspace">
        <article>
          <div className="bar">
            <h2>{family === "traces" ? "My traces" : "Training set"}</h2>
            <button
              className="link more"
              disabled={busy}
              onClick={() => {
                setWorkspaces((all) => ({ ...all, [family]: fresh(family) }));
                show(false);
              }}
            >
              <RotateCcw />
              Reset set
            </button>
          </div>
          <div className="split-counts">
            <span>{training} training</span>
            <span>{held} held out</span>
            <span>{rows.length - training - held} skipped</span>
          </div>
          <div className="scroller" key={family}>
            {rows.map((row, i) => (
              <SampleEditor
                key={row.id}
                row={row}
                index={i}
                disabled={busy}
                issue={issues?.find((e) => e.row === i)}
                update={(change) => edit(i, change)}
              />
            ))}
          </div>
        </article>
        <div className="stack">
          {issues && <Diagnostics issues={issues} />}
          {build ? (
            <>
              <article className="pad stack build">
                <Validation build={build} rows={rows} />
                <div className="row wrap">
                  <input
                    aria-label="Workflow name"
                    maxLength={60}
                    value={name}
                    disabled={saving}
                    onChange={(e) => update({ name: e.target.value, saved: false, saveError: undefined })}
                  />
                  <button disabled={busy || saved || !name.trim()} onClick={persist}>
                    <Save />
                    {saving ? "Saving…" : saved ? "Saved" : "Save"}
                  </button>
                  <button onClick={() => download("workflow", build.workflow)}>
                    <Download />
                    Export
                  </button>
                  <button
                    className="primary"
                    onClick={() => run(build.workflow, runnerInput(family, build.input))}
                  >
                    <Play />
                    Run
                  </button>
                </div>
                {saveError && (
                  <small role="alert" className="error">
                    {saveError}
                  </small>
                )}
                <small>
                  {guides[family].origin}. Validation uses stored examples.
                  {(family === "guesthouse" || family === "tours") &&
                    " The runner suggests a future date for fresh reads."}
                  {family === "tours" && " Age eligibility is unverified."}
                </small>
                <details>
                  <summary>Inferred parameters</summary>
                  <Json data={build.workflow.steps.filter((s) => s.op === "call").map((s) => s.args)} />
                </details>
                <details>
                  <summary>Selection rules and dependencies</summary>
                  <Json
                    data={{
                      selections: build.workflow.steps.filter((s) => s.op === "select"),
                      ...dataflow(build.workflow),
                    }}
                  />
                </details>
              </article>
              <article>
                <div className="bar">
                  <h2>{json ? "Workflow IR" : "Data flow"}</h2>
                  <button onClick={() => show(!json)}>{json ? "Graph" : "JSON IR"}</button>
                </div>
                {json ? (
                  <div className="pad">
                    <Json data={build.workflow} />
                  </div>
                ) : (
                  <Graph key={family} program={build.workflow} />
                )}
              </article>
            </>
          ) : (
            <Guide family={family} />
          )}
        </div>
      </div>
    </>
  );
}
