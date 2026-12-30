import { Activity, lazy, Suspense, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  LayoutDashboard,
  Route,
  Workflow,
  SquareTerminal,
  FlaskConical,
  Library,
  PanelLeft,
  ChevronRight,
  X,
  BookOpen,
  Bot,
  HardDrive,
  ExternalLink,
  Box,
  Check,
  ArrowUpRight,
} from "lucide-react";
import { importTrace, tours, guesthouse, pizza } from "../packages/trace-recorder";
import type { Grant } from "../packages/schema-compiler/report";
import type { RunReport } from "../packages/runtime/session";
import {
  original,
  recordings,
  reference,
  library,
  type Entry,
  type Host,
  type Recording,
  type Saved,
} from "./model";
import { Overview } from "./overview";
import { Inspector, Library as Programs, Runner } from "./tools";
import "./style.css";
const Studio = lazy(() => import("./studio"));
const Lab = lazy(() => import("./lab"));
const views = [
  ["dashboard", "Dashboard", LayoutDashboard],
  ["traces", "Trace inspector", Route],
  ["studio", "Compiler studio", Workflow],
  ["runner", "Workflow runner", SquareTerminal],
  ["lab", "Benchmark lab", FlaskConical],
  ["library", "Workflow library", Library],
] as const;
function App() {
  const [route, setRoute] = useState(location.hash.slice(1));
  const [collapsed, collapse] = useState(false);
  const [mobile, menu] = useState(false);
  const [host, connect] = useState<Host>();
  const [storage, setStorage] = useState(true);
  const [list, update] = useState<Saved[]>([]);
  const [chosen, choose] = useState(original);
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
  const programs = [original, ...list];
  const add = (item: Recording) =>
    setRecords((old) =>
      [item, ...old.filter((r) => r.trace.executionId !== item.trace.executionId)].slice(0, 128),
    );
  const append = (entry: Entry) => setRuns((old) => [...old, entry].slice(-500));
  const go = (path: string) => {
    location.hash = path;
    menu(false);
  };
  const run = (item: Saved) => {
    choose(item);
    go("runner");
  };
  const save = async (name: string, workflow: Saved["workflow"], sampleInput?: unknown) => {
    update(await library("put", { id: crypto.randomUUID(), at: Date.now(), name: name.trim(), workflow, sampleInput }));
  };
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
    <div className={"shell " + (collapsed ? "compact " : "") + (mobile ? "mobile" : "")}>
      {mobile && <button className="scrim" aria-label="Close menu" onClick={() => menu(false)} />}
      <aside>
        <div className="brand">
          <svg width="34" height="34" viewBox="0 0 36 36" aria-hidden="true">
            <path fill="#36e4af" d="M1 26 14 4h8L9 26zM12 31 26 7l4 7-10 17zM24 31l8-14 4 7-4 7z" />
          </svg>
          <b>
            Agent<span>JIT</span>
          </b>
        </div>
        <nav>
          <div className="eyebrow">Workspace</div>
          {views.map(([id, label, Icon]) => (
            <button
              key={id}
              title={label}
              aria-label={label}
              aria-current={page === id ? "page" : undefined}
              onClick={() => go(id)}
            >
              <Icon />
              <span>{label}</span>
            </button>
          ))}
        </nav>
        <div className="bottom">
          <button onClick={() => docs.current?.showModal()} title="Quick guide">
            <BookOpen />
            <span>Quick guide</span>
            <ArrowUpRight />
          </button>
          <a href="/" target="_blank" rel="noreferrer" title="Guesthouse">
            <ExternalLink />
            <span>Guesthouse</span>
            <ArrowUpRight />
          </a>
          <div className="device">
            <div className="tile">
              <HardDrive />
            </div>
            <div>
              Local workspace<small>{storage ? "Browser storage" : "Storage unavailable"}</small>
            </div>
          </div>
        </div>
      </aside>
      <div className="body">
        <header>
          <button
            className="icon"
            aria-label="Toggle navigation"
            onClick={() => (window.innerWidth <= 850 ? menu(!mobile) : collapse(!collapsed))}
          >
            <PanelLeft />
          </button>
          <div className="crumb">
            Workspace <ChevronRight size={14} />
          </div>
          <b>{title}</b>
          <div className="spacer" />
          <span className={"online " + (!host ? "offline" : "")}>
            <i />
            {host ? "Runtime connected" : "Runtime offline"}
          </span>
          <button onClick={open} disabled={!host}>
            <Bot />
            Agent console
          </button>
          <button onClick={() => toursDialog.current?.showModal()}>
            <Bot /> Tours console
          </button>
        </header>
        <main>
          {!storage && <div className="error">Browser storage unavailable. Saving programs is disabled.</div>}
          {notice && (
            <div className="row between pad notice" role="status">
              {notice}
              <button className="icon" aria-label="Dismiss" onClick={() => notify("")}>
                <X />
              </button>
            </div>
          )}
          <Suspense fallback={<p role="status">Loading {title}…</p>}>
            {page === "dashboard" && (
              <Overview rows={[...reference, ...runs]} count={programs.length} go={go} />
            )}
            {page === "traces" && <Inspector records={records} add={add} open={open} />}
            {visited.has("studio") && (
              <Activity mode={page === "studio" ? "visible" : "hidden"}>
                <Studio
                  key={records.map((r) => r.trace.executionId).join()}
                  records={records}
                  save={save}
                  run={(workflow, sampleInput) => run({ workflow, sampleInput, id: "draft", name: "Compiled draft", at: 0 })}
                />
              </Activity>
            )}
            {page === "library" && (
              <Programs
                items={programs}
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
                items={chosen.id === "draft" ? [chosen, ...programs] : programs}
                chosen={chosen}
                choose={choose}
                append={append}
                host={host}
                runSchema={runSchema}
                review={(show) => (show ? open() : dialog.current?.close())}
              />
            )}
            {visited.has("lab") && (
              <Activity mode={page === "lab" ? "visible" : "hidden"}>
                <Lab host={host} append={append} records={records} open={open} />
              </Activity>
            )}
          </Suspense>
        </main>
      </div>
      <dialog ref={dialog} className="console" aria-label="Guesthouse agent console">
        <div className="bar">
          <h2>
            <Bot />
            Guesthouse agent
          </h2>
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
          <h2>
            <Box /> Explore a real workflow
          </h2>
          <p>
            The dashboard includes {reference.length} recorded Chrome runs on a fictional guesthouse. Choose
            This session to isolate your activity.
          </p>
          <p>
            Compile the four scripted test recordings in Compiler studio. Save the program or run it
            immediately. Workflow runner fetches current prices without a key.
          </p>
          <p>
            For live traces, configure a provider in Agent console, enable recording and ask for a search
            followed by the cheapest quote, without extras. Supply your original task inputs in Compiler
            studio.
          </p>
          <p>
            Benchmark lab checks fresh results against the reservation book. A comparison requires a matching
            non-mock agent trace. Only saved workflows persist across reloads.
          </p>
          <button
            onClick={() => {
              docs.current?.close();
              go("studio");
            }}
          >
            <Check />
            Open compiler studio
          </button>
        </div>
      </dialog>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
