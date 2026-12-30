import { useState } from "react";
import { Background, Controls, ReactFlow, Position } from "@xyflow/react";
import { ArrowRight, Braces, Download, Network, Save, Workflow as Flow, Play } from "lucide-react";
import { compileProgram, type Program, type Evidence } from "../packages/schema-compiler";
import { demoCatalog } from "../packages/schema-compiler/catalog";
import { pizzaExamples } from "../examples/pizza-training";
import { normalizeRecording } from "./normalize";
import { download, fmt, pretty, type Recording } from "./model";
import { Head, Json } from "./overview";
import "@xyflow/react/dist/style.css";

function dataflow(program: Program) {
  const nodes: { id: string; kind: string }[] = [];
  const edges: { from: string; to: string; field: string }[] = [];
  const input = (path: string[]) => {
    const id = "input:" + JSON.stringify(path);
    if (!nodes.some(n => n.id === id)) nodes.push({ id, kind: "input" });
    return id;
  };
  program.steps.forEach((step, i) => {
    const id = "step:" + i;
    if (step.op === "select") edges.push({ from: "step:" + step.call, to: id, field: step.list + "." + step.by });
    else for (const [name, b] of Object.entries(step.args)) {
      if (b.source === "input") edges.push({ from: input(b.path), to: id, field: name });
      if (b.source === "offset") {
        edges.push({ from: input(b.date), to: id, field: name + " date" });
        edges.push({ from: input(b.days), to: id, field: name + " days" });
      }
      if (b.source === "field") edges.push({ from: "step:" + b.selection, to: id, field: name + "." + b.field });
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
      n.kind === "input" ? JSON.parse(n.id.slice(6)).join(".") :
        program.steps[Number(n.id.slice(5))]?.op === "call"
          ? (program.steps[Number(n.id.slice(5))] as Extract<Program["steps"][number], { op: "call" }>).tool : n.id;
    const offset = n.id === "choice" || n.id === "room" ? -116 : n.id === "arg:checkOut" ? -82 : 0;
    return {
      id: n.id,
      position: { x: offset + (peers.indexOf(n) - (peers.length - 1) / 2) * 164, y: col * 84 },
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
    animated: e.from === focus || e.to === focus,
    style: { stroke: e.from === focus || e.to === focus ? "#36dead" : "#657282", strokeWidth: 1.6 },
  }));
  return (
    <>
      <div className="graph">
        <ReactFlow
          className="dark"
          nodes={nodes}
          edges={edges}
          fitView
          minZoom={0.2}
          nodesConnectable={false}
          nodesDraggable={false}
          onNodeClick={(_, n) => select(n.id)}
        >
          <Background />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
      <div className="pad">
        <div className="eyebrow">Selected node · {focus}</div>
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
type Build = { workflow: Program; ms: number; trainingCount: number; heldOutCount: number; heldOutToolCalls: number; input: unknown };
export default function Studio({
  records,
  save,
  run,
}: {
  records: Recording[];
  save: (name: string, w: Program, input?: unknown) => Promise<void>;
  run: (w: Program, input?: unknown) => void;
}) {
  const [labels, setLabels] = useState(() => records.map((r) => pretty(r.input) ?? "{}"));
  const [outputs, setOutputs] = useState(() => records.map(r => r.output === undefined ? "" : pretty(r.output)));
  const [roles, setRoles] = useState<string[]>(() =>
    records.map((r, i) =>
      r.source === "Scripted test" ? (i === records.length - 1 ? "Holdout" : "Training") : "Skip",
    ),
  );
  const [build, setBuild] = useState<Build>();
  const [error, setError] = useState("");
  const [json, show] = useState(false);
  const [name, setName] = useState("Room selection");
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  function reset() {
    setBuild(undefined);
    setError("");
    setSaved(false);
  }
  async function compile() {
    reset();
    setPending(true);
    try {
      const examples = (role: string): Evidence[] =>
        records.flatMap((record, i) =>
          roles[i] === role ? [normalizeRecording(record, JSON.parse(labels[i]!), outputs[i]?.trim() ? JSON.parse(outputs[i]!) : undefined)] : [],
        );
      const training = examples("Training"),
        heldOut = examples("Holdout");
      const start = performance.now();
      const workflow = await compileProgram(training, heldOut, demoCatalog);
      setBuild({ workflow, ms: performance.now() - start, trainingCount: training.length,
        heldOutCount: heldOut.length, heldOutToolCalls: heldOut.reduce((n, e) => n + e.calls.length, 0), input: heldOut[0]!.input });
    } catch (e) {
      setError(
        e instanceof SyntaxError
          ? "Enter valid JSON for each selected input."
          : e instanceof Error
            ? e.message
            : "Compilation failed",
      );
    } finally {
      setPending(false);
    }
  }
  async function compilePizzaExample() {
    reset();
    setPending(true);
    try {
      const examples = pizzaExamples();
      const start = performance.now();
      const workflow = await compileProgram(examples.slice(0, 4), examples.slice(4), demoCatalog);
      setName("Cheapest pizza menu item");
      setBuild({ workflow, ms: performance.now() - start, trainingCount: 4,
        heldOutCount: 2, heldOutToolCalls: 2, input: examples[4]!.input });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Pizza example compilation failed");
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <Head title="Compiler studio" sub="Infer a procedure and validate it on separate examples.">
        <button className="primary" onClick={compile} disabled={pending}>
          <Flow />
          {pending ? "Compiling…" : "Compile workflow"}
        </button>
        <button onClick={compilePizzaExample} disabled={pending}>Compile Pizza example</button>
      </Head>
      <div className="split">
        <article>
          <div className="bar">
            <h2>Training set</h2>
            <code>{records.length} traces</code>
          </div>
          <p className="hint">
            Provide the original typed input for each trace. Select at least two training runs and one holdout. Only reviewed native receipts are supported.
          </p>
          <div className="scroller">
            {records.map(({ trace, source }, i) => (
              <div className="sample" key={trace.executionId}>
                <div className="row between">
                  <div>
                    <code>{trace.executionId.slice(0, 8)}</code>
                    <small>{source}</small>
                  </div>
                  <select
                    disabled={pending}
                    aria-label={"Role " + (i + 1)}
                    value={roles[i]}
                    onChange={(e) => {
                      reset();
                      setRoles(roles.map((r, j) => (i === j ? e.target.value : r)));
                    }}
                  >
                    <option>Training</option>
                    <option>Holdout</option>
                    <option>Skip</option>
                  </select>
                </div>
                {roles[i] !== "Skip" && (
                  <>
                  <textarea
                    disabled={pending}
                    aria-label={"Task input " + (i + 1)}
                    rows={5}
                    maxLength={4096}
                    value={labels[i]}
                    onChange={(e) => {
                      reset();
                      setLabels(labels.map((v, j) => (i === j ? e.target.value : v)));
                    }}
                  />
                  {records[i]!.trace.origin.includes("localhost") || records[i]!.trace.spans.some(s => s.kind === "tool" && s.name === "website_find_departures") ? (
                    <label>
                      Observed structured goal (JSON)
                      <textarea aria-label={"Observed goal " + (i + 1)} value={outputs[i]} placeholder={'"tour-id"'}
                        onChange={e => { reset(); setOutputs(outputs.map((v, j) => j === i ? e.target.value : v)); }} />
                    </label>
                  ) : null}
                  </>
                )}
              </div>
            ))}
          </div>
        </article>
        <div className="stack">
          {error && (
            <article className="pad error" role="alert">
              <h2>Compilation rejected</h2>
              {error}
            </article>
          )}
          {build ? (
            <>
              <article className="pad stack">
                <div className="row between">
                  <h2 className="accent">Validation passed</h2>
                  <code>{fmt(build.ms)} ms</code>
                </div>
                <div>
                  {build.trainingCount} training · {build.heldOutCount} held out ·{" "}
                  {build.heldOutToolCalls} structurally checked held-out calls
                </div>
                <div className="row wrap">
                  <input
                    aria-label="Workflow name"
                    maxLength={60}
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      setSaved(false);
                    }}
                  />
                  <button
                    disabled={saved || !name.trim()}
                    onClick={async () => {
                      try {
                        await save(name, build.workflow, build.input);
                        setSaved(true);
                      } catch {
                        setError("Could not save to IndexedDB.");
                      }
                    }}
                  >
                    <Save />
                    {saved ? "Saved" : "Save"}
                  </button>
                  <button onClick={() => download("workflow", build.workflow)}>
                    <Download />
                    Export
                  </button>
                  <button className="primary" onClick={() => run(build.workflow, build.input)}>
                    <Play />
                    Run
                  </button>
                </div>
                <details>
                  <summary>Inferred parameters</summary>
                  <Json data={build.workflow.steps.filter(s => s.op === "call").map(s => s.args)} />
                </details>
                <details>
                  <summary>Selection rules and dependencies</summary>
                  <Json data={{ selections: build.workflow.steps.filter(s => s.op === "select"), ...dataflow(build.workflow) }} />
                </details>
              </article>
              <article>
                <div className="bar">
                  <h2>{json ? "Workflow IR" : "Data flow"}</h2>
                  <button onClick={() => show(!json)}>
                    {json ? (
                      <>
                        <Network />
                        Graph
                      </>
                    ) : (
                      <>
                        <Braces />
                        JSON IR
                      </>
                    )}
                  </button>
                </div>
                {json ? (
                  <div className="pad">
                    <Json data={build.workflow} />
                  </div>
                ) : (
                  <Graph program={build.workflow} />
                )}
              </article>
            </>
          ) : (
            <article className="pad stack">
              <h2>Compilation plan</h2>
              <div className="plan">
                <Network />
                Infer bindings <ArrowRight /> Validate calls <ArrowRight /> Emit JSON
              </div>
              <p>
                The default set includes three scripted guesthouse training turns and one held-out turn.
                Record Harbor Tours turns in its agent console and provide their observed structured goals to compile that family.
              </p>
              <p>Compile to inspect the inferred parameters, dependency graph and validation results.</p>
            </article>
          )}
        </div>
      </div>
    </>
  );
}
