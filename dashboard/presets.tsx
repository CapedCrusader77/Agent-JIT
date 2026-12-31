import { useEffect, useState } from "react";
import { Bookmark, BookmarkPlus, X } from "lucide-react";
import { z } from "zod";
import type { Saved } from "./model";
import { presets, type Preset } from "./run-data";

export function Presets({
  workflow,
  read,
  load,
  disabled,
}: {
  workflow: Saved;
  read: () => unknown;
  load: (preset: Preset) => void;
  disabled: boolean;
}) {
  const [list, setList] = useState<Preset[]>([]);
  const [busy, setBusy] = useState(true);
  const [editing, edit] = useState(false);
  const [name, rename] = useState("");
  const [error, fail] = useState("");
  useEffect(() => {
    let active = true;
    presets(workflow)
      .then((values) => {
        if (active) setList(values);
      })
      .catch(() => {
        if (active) fail("Cannot read saved presets. Check browser storage.");
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [workflow]);

  async function update(remove?: Preset) {
    if (busy || disabled) return;
    if (remove && !confirm("Remove preset “" + remove.name + "”?")) return;
    setBusy(true);
    fail("");
    try {
      const change = remove
        ? { remove: remove.id }
        : { add: { id: crypto.randomUUID(), name, input: read() } };
      setList(await presets(workflow, change));
      edit(false);
      rename("");
    } catch (e) {
      fail(
        e instanceof z.ZodError || e instanceof SyntaxError
          ? "Check the input fields before saving."
          : e instanceof Error && !(e instanceof DOMException)
            ? e.message
            : "Cannot update presets. Check browser storage.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="presets" aria-label="Input presets">
      <div className="row between wrap">
        <h3>Input presets {list.length > 0 && <small>({list.length})</small>}</h3>
        <button
          type="button"
          className="link more"
          disabled={busy || disabled}
          aria-expanded={editing}
          onClick={() => {
            edit(!editing);
            fail("");
          }}
        >
          <BookmarkPlus />
          Save preset
        </button>
      </div>
      {editing && (
        <form
          className="save-preset"
          onSubmit={(e) => {
            e.preventDefault();
            void update();
          }}
        >
          <input
            autoFocus
            required
            maxLength={48}
            aria-label="Preset name"
            placeholder="Preset name"
            disabled={busy || disabled}
            value={name}
            onChange={(e) => rename(e.target.value)}
          />
          <div className="row wrap">
            <button className="primary" disabled={!name.trim() || busy || disabled}>
              Save inputs
            </button>
            <button
              type="button"
              onClick={() => {
                edit(false);
                fail("");
              }}
            >
              Cancel
            </button>
          </div>
          <small>
            Stores the current inputs in this browser. Exclude private data. Approvals are never saved.
          </small>
        </form>
      )}
      {busy && <small>Updating presets…</small>}
      {error && (
        <small className="error" role="alert">
          {error}
        </small>
      )}
      {list.length > 0 && (
        <div className="preset-list">
          {list.map((p) => (
            <div className="row" key={p.id}>
              <button
                type="button"
                disabled={busy || disabled}
                aria-label={"Load preset " + p.name}
                onClick={() => {
                  fail("");
                  edit(false);
                  load(p);
                }}
              >
                <Bookmark />
                {p.name}
              </button>
              <button
                type="button"
                className="icon"
                disabled={busy || disabled}
                aria-label={"Remove preset " + p.name}
                onClick={() => void update(p)}
              >
                <X />
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
