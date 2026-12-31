import { useState } from "react";
import { Star } from "lucide-react";
import { download, importProgram, type Saved } from "./model";
import { Head, Json } from "./overview";
import { FileButton } from "./tools";
import { defaultFilters, describeWorkflow, findWorkflows, type WorkflowInfo } from "./library-data";
import { VersionComparison } from "./version-comparison";

export default function Library({
  items,
  favorites,
  loading,
  favorite,
  save,
  remove,
  run,
}: {
  items: Saved[];
  favorites?: Set<string>;
  loading: boolean;
  favorite: (item: Saved, value: boolean) => Promise<void>;
  save: (name: string, w: Saved["workflow"]) => Promise<void>;
  remove: (item: Saved) => void;
  run: (item: Saved) => void;
}) {
  const [filters, set] = useState(defaultFilters);
  const [expanded, expand] = useState(false);
  const [selection, compare] = useState<{ selected: WorkflowInfo; entries: WorkflowInfo[] }>();
  const [saving, wait] = useState(false);
  const [error, fail] = useState("");
  const entries = items.map(describeWorkflow);
  const shown = findWorkflows(entries, filters, favorites ?? new Set());
  const sites = [...new Set(entries.map((row) => row.site))].sort();
  const active = [filters.site, filters.source, filters.inputs, filters.version].filter(Boolean);
  const filtered = active.length || filters.query || filters.favorites;
  const starred = items.filter((item) => favorites?.has(item.id)).length;

  function openComparison(selected: WorkflowInfo) {
    // Keep the two selectors stable if a pending storage transaction refreshes the list.
    const matches = new Set(shown);
    compare({ selected, entries: [...shown, ...entries.filter((row) => !matches.has(row))] });
  }

  async function toggle(item: Saved) {
    if (!favorites || saving) return;
    wait(true);
    fail("");
    try {
      await favorite(item, !favorites.has(item.id));
    } catch {
      fail(
        "Could not update favorites. Reload to check browser storage and confirm the workflow still exists.",
      );
    } finally {
      wait(false);
    }
  }

  return (
    <>
      <Head title="Workflow library">
        <button disabled={entries.length < 2 || !shown.length} onClick={() => openComparison(shown[0]!)}>
          Compare versions
        </button>
        <FileButton
          label="Import workflow"
          read={async (text, name) => {
            await save(
              name
                .replace(/\.json$/i, "")
                .trim()
                .slice(0, 60) || "Imported",
              importProgram(text),
            );
            set(defaultFilters);
          }}
        />
      </Head>
      <section className="library-controls stack" aria-label="Library controls">
        <div className="row wrap">
          <label className="search">
            <input
              type="search"
              aria-label="Search workflows"
              placeholder="Search by name, tool, site, input or ID"
              value={filters.query}
              onChange={(e) => set({ ...filters, query: e.target.value })}
            />
          </label>
          <button
            aria-label="Favorites only"
            aria-pressed={filters.favorites}
            onClick={() => set({ ...filters, favorites: !filters.favorites })}
          >
            Favorites{starred ? " (" + starred + ")" : ""}
          </button>
          <button aria-controls="library-filters" aria-expanded={expanded} onClick={() => expand(!expanded)}>
            Filters{active.length ? " (" + active.length + ")" : ""}
          </button>
          <select
            aria-label="Sort workflows"
            value={filters.sort}
            onChange={(e) => set({ ...filters, sort: e.target.value })}
          >
            <option value="recent">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="name">Name A–Z</option>
            <option value="favorites">Favorites first</option>
            <option value="steps">Most steps</option>
          </select>
        </div>
        <div hidden={!expanded} id="library-filters">
          <label>
            Site
            <select
              aria-label="Workflow site"
              value={filters.site}
              onChange={(e) => set({ ...filters, site: e.target.value })}
            >
              <option value="">All sites</option>
              {[...new Set([...sites, filters.site])].filter(Boolean).map((site) => (
                <option key={site}>{site}</option>
              ))}
            </select>
          </label>
          <label>
            Source
            <select
              aria-label="Workflow source"
              value={filters.source}
              onChange={(e) => set({ ...filters, source: e.target.value })}
            >
              <option value="">All sources</option>
              <option>Bundled</option>
              <option>Saved</option>
            </select>
          </label>
          <label>
            IR version
            <select
              aria-label="IR version"
              value={filters.version}
              onChange={(e) => set({ ...filters, version: e.target.value })}
            >
              <option value="">All versions</option>
              <option value="1">IR v1</option>
              <option value="2">IR v2</option>
            </select>
          </label>
          <label>
            Inputs
            <select
              aria-label="Workflow inputs"
              value={filters.inputs}
              onChange={(e) => set({ ...filters, inputs: e.target.value })}
            >
              <option value="">All inputs</option>
              <option value="required">With inputs</option>
              <option value="none">No inputs</option>
            </select>
          </label>
        </div>
      </section>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="row between wrap library-count">
        <span role="status">
          {loading
            ? "Loading workflows…"
            : shown.length + " of " + items.length + (items.length === 1 ? " workflow" : " workflows")}
        </span>
        {filtered ? (
          <button className="link more" onClick={() => set(defaultFilters)}>
            Clear filters
          </button>
        ) : (
          entries.length === 1 &&
          !loading && <small>Save or import another workflow to compare versions.</small>
        )}
      </div>
      {!shown.length && !loading && (
        <section className="library-empty">
          <h2>{filters.favorites && !starred ? "No favorites yet" : "No matching workflows"}</h2>
          <p>
            {filters.favorites && !starred
              ? "Select the star on a workflow to add it here."
              : "Try a different search or clear the filters."}
          </p>
        </section>
      )}
      {shown.map((row) => {
        const { item, site, inputs, tools, source } = row;
        const isFavorite = !!favorites?.has(item.id);
        return (
          <article key={item.id} className="workflow-card">
            <div className="bar wrap">
              <div className="row workflow-identity">
                <button
                  className="icon workflow-star"
                  disabled={!favorites || saving}
                  aria-pressed={isFavorite}
                  aria-label={"Favorite " + item.name}
                  title={isFavorite ? "Remove from favorites" : "Add to favorites"}
                  onClick={() => toggle(item)}
                >
                  <Star />
                </button>
                <div>
                  <h2>{item.name}</h2>
                  <small>
                    {site}, IR v{item.workflow.version}, {item.workflow.steps.length} steps,{" "}
                    {item.at ? new Date(item.at).toLocaleString() : "Bundled program"},{" "}
                    <code title={item.id}>{item.id.slice(0, 8)}</code>
                  </small>
                </div>
              </div>
              <div className="actions">
                {source === "Saved" && (
                  <button
                    onClick={() => {
                      if (confirm("Remove this saved workflow and its input presets?")) remove(item);
                    }}
                  >
                    Remove
                  </button>
                )}
                <button onClick={() => download("workflow", item.workflow)}>
                  Export
                </button>
                {entries.length > 1 && (
                  <button
                    title="Compare this version"
                    aria-label={"Compare " + item.name}
                    onClick={() => openComparison(row)}
                  >
                    Compare
                  </button>
                )}
                <button className="primary" onClick={() => run(item)}>
                  Open runner
                </button>
              </div>
            </div>
            <dl className="workflow-facts">
              <dt>Tool calls</dt>
              <dd>{tools.join(", ") || "None"}</dd>
              <dt>Inputs</dt>
              <dd>{inputs.join(", ") || "None"}</dd>
            </dl>
            {(site === "Unrecognized" || site === "Multiple sites") && (
              <p className="warn hint">
                This definition requires one site with recognized read tools. Inspect the IR before opening
                it.
              </p>
            )}
            <details className="pad">
              <summary>Inspect JSON IR</summary>
              <Json data={item.workflow} />
            </details>
          </article>
        );
      })}
      {selection && <VersionComparison {...selection} close={() => compare(undefined)} />}
    </>
  );
}
