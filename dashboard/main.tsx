import { Activity, lazy, Suspense, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { X } from "lucide-react";
import { importTrace, tours, guesthouse, pizza } from "../packages/trace-recorder";
import type { Grant } from "../packages/schema-compiler/report";
import type { RunReport } from "../packages/runtime/session";
import {
  original,
  recordings,
  reference,
  library,
  updateStoredGovernance,
  type Entry,
  type Host,
  type LibraryData,
  type Recording,
  type Saved,
} from "./model";
import { Overview, RunReview } from "./overview";
import { Runner } from "./tools";
import { Inspector } from "./inspector";
import { currentSeal, type Governance } from "./governance-data";
import "./style.css";
const Studio = lazy(() => import("./studio"));
const Lab = lazy(() => import("./lab"));
const Programs = lazy(() => import("./library"));
const views = [
  ["dashboard", "Dashboard", "Dashboard"],
  ["traces", "Trace inspector", "Trace"],
  ["studio", "Compiler studio", "Studio"],
  ["runner", "Workflow runner", "Runner"],
  ["lab", "Benchmark lab", "Lab"],
  ["library", "Workflow library", "Library"],
] as const;
const themeKey = "agentjit-theme";
function initialTheme(): "light" | "dark" {
  try {
    const stored = localStorage.getItem(themeKey);
    if (stored === "light" || stored === "dark") return stored;
  } catch {
    /* Storage can be blocked. Follow the system setting. */
  }
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}
document.documentElement.dataset.theme = initialTheme();
function App() {
  const [theme, setTheme] = useState(initialTheme);
  const [route, setRoute] = useState(location.hash.slice(1));
  const [host, connect] = useState<Host>();
  const [storage, setStorage] = useState(true);
  const [catalog, update] = useState<LibraryData>();
  const [chosen, choose] = useState(original);
  const [draft, setDraft] = useState<Saved>();
  const [reviewEntry, setReviewEntry] = useState<Entry>();
  const [runs, setRuns] = useState<Entry[]>([]);
  const [records, setRecords] = useState(recordings);
  const [notice, notify] = useState("");
  const frame = useRef<HTMLIFrameElement>(null);
  const toursFrame = useRef<HTMLIFrameElement>(null);
  const pizzaFrame = useRef<HTMLIFrameElement>(null);
  const toursDialog = useRef<HTMLDialogElement>(null);
  const pizzaDialog = useRef<HTMLDialogElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const docs = useRef<HTMLDialogElement>(null);
  const [page, title] = views.find((v) => v[0] === route) ?? views[0];
  const [visited, setVisited] = useState(() => new Set([page]));
  useEffect(() => {
    setVisited((old) => (old.has(page) ? old : new Set([...old, page])));
  }, [page]);
  const programs = [original, ...(catalog?.items ?? [])];
  const runnable = draft ? [draft, ...programs] : programs;
  const add = (item: Recording) =>
    setRecords((old) =>
      [item, ...old.filter((r) => r.trace.executionId !== item.trace.executionId)].slice(0, 128),
    );
  const append = (entry: Entry) => setRuns((old) => [...old, entry].slice(-500));
  const go = (path: string) => {
    location.hash = path;
  };
  const switchTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    setTheme(next);
    try {
      localStorage.setItem(themeKey, next);
    } catch {
      /* The choice lasts for this tab only. */
    }
  };
  const run = (item: Saved, entry?: Entry) => {
    setReviewEntry(entry);
    choose(item);
    go("runner");
  };
  const save = async (name: string, workflow: Saved["workflow"], sampleInput?: unknown, compiled = false) => {
    const governance = compiled && workflow.version === 2 ? { seal: await currentSeal(workflow) } : undefined;
    update(await library("put", { id: crypto.randomUUID(), at: Date.now(), name: name.trim(), workflow, sampleInput, governance }));
  };
  async function updateGovernance(item: Saved, governance: Governance, signal?: AbortSignal) {
    signal?.throwIfAborted();
    const next = { ...item, governance };
    if (item.at > 0) update(await updateStoredGovernance(item, governance, signal));
    else setDraft(current => current?.id === item.id ? next : current);
    choose(current => current.id === item.id ? next : current);
  }
  async function runBridgeSchema(program: unknown, input: unknown, grants: Grant[], signal: AbortSignal,
    origin: string, target: Window, modal: HTMLDialogElement | null): Promise<RunReport> {
    const id = crypto.randomUUID();
    if (!modal) throw new Error("Native site is unavailable.");
    if (!modal.open) modal.showModal();
    return await new Promise<RunReport>((resolve, reject) => {
      const cleanup = () => {
        window.removeEventListener("message", receive); signal.removeEventListener("abort", abort);
        modal?.removeEventListener("close", close); clearTimeout(timer);
        if (modal?.open) modal.close();
      };
      const abort = () => {
        target.postMessage({ kind: "agentjit-cancel-v2", id }, origin);
        cleanup(); reject(new Error("Execution cancelled."));
      };
      // A close event can be queued before the next run reopens the dialog.
      const close = () => { if (!modal?.open) abort(); };
      const receive = (e: MessageEvent) => {
        if (e.origin !== origin || e.source !== target || e.data?.kind !== "agentjit-result-v2" || e.data.id !== id) return;
        cleanup(); resolve(e.data.report as RunReport);
      };
      const timer = setTimeout(() => { abort(); }, 95_000);
      window.addEventListener("message", receive);
      modal?.addEventListener("close", close);
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) return abort();
      target.postMessage({ kind: "agentjit-run-v2", id, program, input, grants }, origin);
    });
  }
  async function runSchema(program: unknown, input: unknown, grants: Grant[], signal: AbortSignal): Promise<RunReport> {
    const origins = new Set(grants.map(g => g.origin));
    if (origins.size !== 1 || !grants.length) throw new Error("A workflow must use one approved native site.");
    const origin = grants[0]!.origin;
    if (origin === guesthouse && host) return host.runSchema(program, input, grants, signal);
    if (origin === tours && toursFrame.current?.contentWindow)
      return runBridgeSchema(program, input, grants, signal, tours, toursFrame.current.contentWindow, toursDialog.current);
    if (origin === pizza && pizzaFrame.current?.contentWindow)
      return runBridgeSchema(program, input, grants, signal, pizza, pizzaFrame.current.contentWindow, pizzaDialog.current);
    throw new Error("No approved native host for this workflow.");
  }
  function open() {
    dialog.current?.showModal();
    frame.current?.contentDocument?.querySelector("#assistant")?.scrollIntoView();
  }
  function refresh() {
    try {
      const value = (frame.current?.contentWindow as Window & { agentjitHost?: Host })?.agentjitHost;
      connect(value?.ready ? value : undefined);
    } catch {
      connect(undefined);
    }
  }
  useEffect(() => {
    refresh();
    library("get")
      .then(update)
      .catch(() => setStorage(false));
    const onHash = () => {
      if (location.hash !== "#runner") setReviewEntry(undefined);
      setRoute(location.hash.slice(1));
      window.scrollTo(0, 0);
    };
    const receive = (e: MessageEvent) => {
      const guest = e.origin === location.origin && e.source === frame.current?.contentWindow;
      const tour = e.origin === tours && e.source === toursFrame.current?.contentWindow;
      if (!guest && !tour) return;
      if (e.data?.kind === "agentjit-ready") return refresh();
      if (e.data?.kind !== "agentjit-trace") return;
      try {
        add({ trace: importTrace(e.data.json), source: tour ? "Harbor Tours" : "Guesthouse" });
        notify("Trace captured. Open Trace inspector to view it.");
      } catch {
        notify("The recorder returned an invalid trace.");
      }
    };
    window.addEventListener("message", receive);
    window.addEventListener("hashchange", onHash);
    return () => {
      window.removeEventListener("message", receive);
      window.removeEventListener("hashchange", onHash);
    };
  }, []);
  useEffect(() => {
    document.title = title + " · AgentJIT";
  }, [title]);
  return (
    <>
      <header>
        <a className="brand" href="#dashboard" aria-label="AgentJIT home">
          AgentJIT
        </a>
        <nav aria-label="Workspace">
          {views.map(([id, label, short]) => (
            <button key={id} aria-label={label} aria-current={page === id ? "page" : undefined} onClick={() => go(id)}>
              <span className="full-label">{label}</span>
              <span className="short-label">{short}</span>
            </button>
          ))}
        </nav>
        <span className={"runtime" + (host ? "" : " offline")} title={host ? "Guesthouse runtime connected" : "Guesthouse unavailable"}>
          {host ? "Runtime connected" : "Runtime offline"}
        </span>
        <div className="links">
          <button onClick={open} disabled={!host}>
            Agent console
          </button>
          <button onClick={() => toursDialog.current?.showModal()}>Tours console</button>
          <a href="/" target="_blank" rel="noreferrer">
            Guesthouse
          </a>
          <button onClick={() => docs.current?.showModal()}>Guide</button>
          <button onClick={switchTheme}>{theme === "dark" ? "Light theme" : "Dark theme"}</button>
        </div>
      </header>
      <main data-page={page}>
        {!storage && <div className="error">Browser storage unavailable. Close older dashboard tabs and reload to save workflows and favorites.</div>}
        {notice && (
          <div className="row between notice" role="status">
            {notice}
            <button className="icon" aria-label="Dismiss" onClick={() => notify("")}>
              <X />
            </button>
          </div>
        )}
        <RunReview.Provider value={{ workflows: runnable, review: run }}>
        <Suspense fallback={<p role="status">Loading {title}…</p>}>
          {page === "dashboard" && (
            <Overview rows={[...reference, ...runs]} count={programs.length} go={go} />
          )}
          {page === "traces" && <Inspector records={records} add={add} open={open} />}
          {visited.has("studio") && (
            <Activity mode={page === "studio" ? "visible" : "hidden"}>
              <Studio
                records={records}
                save={(name, workflow, input) => save(name, workflow, input, true)}
                run={async (workflow, sampleInput) => {
                  try {
                    const item = { workflow, sampleInput, id: crypto.randomUUID(), name: "Compiled draft", at: 0,
                      governance: { seal: await currentSeal(workflow) } };
                    setDraft(item);
                    run(item);
                  } catch { notify("Could not seal this workflow. Review its contracts."); }
                }}
              />
            </Activity>
          )}
          {page === "library" && (
            <Programs
              items={programs}
              favorites={catalog?.favorites}
              loading={storage && !catalog}
              favorite={async (item, value) => update(await library(value ? "favorite" : "unfavorite", item))}
              save={save}
              run={run}
              remove={(s) => {
                library("delete", s)
                  .then(update)
                  .catch(() => notify("Unable to delete workflow."));
                if (s.id === chosen.id) choose(original);
              }}
            />
          )}
          {page === "runner" && (
            <Runner
              key={chosen.id}
              items={runnable}
              chosen={chosen}
              initial={reviewEntry}
              choose={item => { setReviewEntry(undefined); choose(item); }}
              append={append}
              host={host}
              runSchema={runSchema}
              updateGovernance={updateGovernance}
              openCandidate={item => { choose(item); setReviewEntry(undefined); }}
              review={(show) => (show ? open() : dialog.current?.close())}
            />
          )}
          {visited.has("lab") && (
            <Activity mode={page === "lab" ? "visible" : "hidden"}>
              <Lab host={host} append={append} records={records} open={open} />
            </Activity>
          )}
        </Suspense>
        </RunReview.Provider>
      </main>
      <dialog ref={dialog} className="console" aria-label="Guesthouse agent console">
        <div className="bar">
          <h2>Guesthouse agent</h2>
          <button className="icon" aria-label="Close console" onClick={() => dialog.current?.close()}>
            <X />
          </button>
        </div>
        <p className="hint">
          {notice ||
            "Enable Record AgentJIT traces below before sending a message. Provider charges may apply."}
        </p>
        <iframe ref={frame} title="Tidewhistle Guesthouse" src="/#assistant" onLoad={refresh} />
      </dialog>
      <dialog ref={toursDialog} className="console" aria-label="Harbor Tours agent console">
        <div className="bar">
          <h2>Harbor Tours agent</h2>
          <button className="icon" aria-label="Close Tours console" onClick={() => toursDialog.current?.close()}><X /></button>
        </div>
        <p className="hint">Enable recording before sending a message. Provider charges may apply.</p>
        <iframe ref={toursFrame} title="Harbor Tours" src={tours + "/#assistant"} />
      </dialog>
      <dialog ref={pizzaDialog} className="console" aria-label="Little Oven Pizza agent console">
        <div className="bar">
          <h2>Little Oven Pizza agent</h2>
          <button className="icon" aria-label="Close Pizza console" onClick={() => pizzaDialog.current?.close()}><X /></button>
        </div>
        <p className="hint">Enable recording before sending a message. Provider charges may apply.</p>
        <iframe ref={pizzaFrame} title="Little Oven Pizza" src={pizza + "/#assistant"} />
      </dialog>
      <dialog ref={docs} aria-label="Quick guide">
        <div className="bar">
          <h2>Quick guide</h2>
          <button className="icon" onClick={() => docs.current?.close()} aria-label="Close guide">
            <X />
          </button>
        </div>
        <div className="pad stack">
          <p>
            The dashboard includes {reference.length} recorded Chrome runs on a fictional guesthouse. Choose
            This session to isolate your activity.
          </p>
          <p>
            Choose Guesthouse, Harbor Tours or Pizza in Compiler studio. Inspect the examples and holdout results,
            then open the runner to request fresh reads. No provider key is needed for these examples.
          </p>
          <p>
            For live traces, configure a provider in Agent console, enable recording and ask for a search
            followed by the cheapest quote, without extras. Supply your original task inputs in Compiler
            studio.
          </p>
          <p>
              Benchmark lab checks fresh results against the reservation book. Compare sessions or inspect failed
              checks. Only the agent comparison requires a matching non-mock trace. Saved workflows and input
              presets persist in this browser. Run history and benchmark sessions clear on reload.
          </p>
          <button
            onClick={() => {
              docs.current?.close();
              go("studio");
            }}
          >
            Open compiler studio
          </button>
        </div>
      </dialog>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
