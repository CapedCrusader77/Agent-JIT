import { useState } from "react";
import { ArrowLeftRight, X } from "lucide-react";
import { ChangeList } from "./comparison";
import { compareWorkflows, type WorkflowInfo } from "./library-data";
import { download } from "./model";

function output({ item: { workflow } }: WorkflowInfo) {
  if (workflow.version === 1) {
    const last = workflow.steps.at(-1)!;
    return last.op === "RETURN" ? last.from : "—";
  }
  const out = workflow.output;
  return out.kind + "[" + out.index + "]" + (out.kind === "selection" ? "." + out.field : "");
}

export function VersionComparison({
  entries,
  selected,
  close,
}: {
  entries: WorkflowInfo[];
  selected: WorkflowInfo;
  close: () => void;
}) {
  const [b, setB] = useState(selected);
  const [a, setA] = useState(() => {
    const others = entries.filter((row) => row.item.id !== selected.item.id);
    return (
      others.find((row) => row.item.name === selected.item.name) ??
      others.find((row) => row.site === selected.site) ??
      others[0]!
    );
  });
  const [filter, setFilter] = useState("");
  const report = compareWorkflows(a.item, b.item);
  const { difference } = report;
  const visible = filter ? difference.filter((d) => d.kind === filter) : difference;
  const metrics = [
    ["IR format", "v" + a.item.workflow.version, "v" + b.item.workflow.version],
    ["Site", a.site, b.site],
    ["Steps", a.item.workflow.steps.length, b.item.workflow.steps.length],
    ["Inputs", a.inputs.join(", ") || "None", b.inputs.join(", ") || "None"],
    ["Tools", a.tools.join(" → ") || "None", b.tools.join(" → ") || "None"],
    ["Selection", a.selections.join(", ") || "None", b.selections.join(", ") || "None"],
    ["Result", output(a), output(b)],
  ];
  function picker(
    label: string,
    current: WorkflowInfo,
    other: WorkflowInfo,
    choose: (row: WorkflowInfo) => void,
  ) {
    return (
      <label>
        {label}
        <select
          aria-label={label}
          value={current.item.id}
          onChange={(event) => {
            choose(entries.find((row) => row.item.id === event.target.value)!);
            setFilter("");
          }}
        >
          {entries.map(({ item }) => (
            <option key={item.id} value={item.id} disabled={item.id === other.item.id}>
              {item.name} · v{item.workflow.version} · {item.id.slice(0, 8)}
            </option>
          ))}
        </select>
        <small>
          {current.item.at ? new Date(current.item.at).toLocaleString() : "Bundled program"} ·{" "}
          <code>{current.item.id.slice(0, 8)}</code>
        </small>
      </label>
    );
  }
  return (
    <dialog
      className="comparison versions"
      aria-label="Compare versions"
      onCancel={close}
      ref={(el) => {
        if (el && !el.open) el.showModal();
      }}
    >
      <div className="bar">
        <h2>Compare versions</h2>
        <div className="row">
          <button
            aria-label="Export version comparison"
            onClick={() => download("workflow-comparison", report)}
          >
            Export
          </button>
          <button className="icon" aria-label="Close comparison" onClick={close}>
            <X />
          </button>
        </div>
      </div>
      <div className="pad stack">
        <div className="pickers">
          {picker("Version A", a, b, setA)}
          <button
            className="icon"
            aria-label="Swap versions"
            title="Swap versions"
            onClick={() => {
              setA(b);
              setB(a);
              setFilter("");
            }}
          >
            <ArrowLeftRight />
          </button>
          {picker("Version B", b, a, setB)}
        </div>
        <small>
          Compare two library entries from A to B. IR versions identify the format. Each save has its own ID.
        </small>
        {(a.site !== b.site || a.item.workflow.version !== b.item.workflow.version) && (
          <small className="warn">
            These workflows use different {a.site !== b.site ? "sites" : "IR formats"}. Field differences
            compare the stored definitions by path.
          </small>
        )}
        <table aria-label="Workflow overview">
          <thead>
            <tr>
              <th>Property</th>
              <th>Version A</th>
              <th>Version B</th>
            </tr>
          </thead>
          <tbody>
            {metrics.map(([key, before, after]) => (
              <tr key={key} className={before === after ? "" : "changed"}>
                <td>{key}</td>
                <td>{before}</td>
                <td>{after}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!!difference.length && (
          <div className="segmented version-kinds" role="group" aria-label="Change type">
            {["", "added", "modified", "removed"].map((kind) => (
              <button key={kind} aria-pressed={filter === kind} onClick={() => setFilter(kind)}>
                {kind ? kind[0]!.toUpperCase() + kind.slice(1) : "All"}{" "}
                {kind ? difference.filter((d) => d.kind === kind).length : difference.length}
              </button>
            ))}
          </div>
        )}
        <ChangeList
          title="IR changes"
          rows={visible}
          subject="Version"
          empty={difference.length ? "No fields in this category." : "Identical workflow definitions."}
        />
      </div>
    </dialog>
  );
}
