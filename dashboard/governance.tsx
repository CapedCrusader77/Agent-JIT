import { useEffect, useRef, useState } from "react";
import { canonical, fingerprint, promotionGate, type ShadowResult } from "../packages/governance";
import { demoCatalog } from "../packages/schema-compiler/catalog";
import type { Grant } from "../packages/schema-compiler/report";
import type { RunReport } from "../packages/runtime/session";
import { currentSeal, recordReview, reviewState, sealMatches, type Governance } from "./governance-data";
import type { Saved } from "./model";
import { Json } from "./overview";

type Execute = (program: unknown, input: unknown, grants: Grant[], signal: AbortSignal) => Promise<RunReport>;
function grants(item: Saved): Grant[] {
  if (item.workflow.version !== 2) throw new Error("Select a v2 workflow");
  const result = item.workflow.steps.flatMap(s => s.op === "call" ? [{ tool: s.tool, origin: demoCatalog[s.tool]?.origin }] : []);
  if (!result.length || result.some(g => !g.origin) || new Set(result.map(g => g.origin)).size !== 1)
    throw new Error("A reviewed single-site workflow is required");
  return result as Grant[];
}
async function fresh(item: Saved, input: unknown, execute: Execute, signal: AbortSignal) {
  if (item.workflow.version !== 2 || !await sealMatches(item.workflow, item.governance?.seal))
    throw new Error("Contract review required");
  signal.throwIfAborted();
  const report = await execute(item.workflow, input, grants(item), signal);
  signal.throwIfAborted();
  if (report.status !== "completed" || report.modelCallCount !== 0 || report.schemaOutput === undefined)
    throw new Error("Native read stopped: " + report.message);
  // The same-origin native host can return objects from its iframe realm.
  // Clone into this realm before canonical comparison and evidence storage.
  return structuredClone(report.schemaOutput);
}

// All operations are explicit. Each native execution receives only the listed
// read grants, and partner sites still perform their own local consent review.
export function GovernancePanel({ chosen, items, input, inputRevision, execute, update, open, busy, onBusy }: {
  chosen: Saved; items: Saved[]; input: () => unknown; inputRevision: string; execute: Execute;
  update: (item: Saved, value: Governance, signal?: AbortSignal) => Promise<void>; open: (item: Saved) => void;
  busy: boolean; onBusy: (value: boolean) => void;
}) {
  const [candidateId, select] = useState("");
  const [expected, setExpected] = useState("");
  const [approved, approve] = useState(false);
  const [promotion, approvePromotion] = useState(false);
  const [results, setResults] = useState<ShadowResult[]>([]);
  const [message, setMessage] = useState("");
  const [output, setOutput] = useState<unknown>();
  const [controller, setController] = useState<AbortController>();
  const operation = useRef<AbortController | undefined>(undefined);
  const candidate = items.find(i => i.id === candidateId && i.id !== chosen.id && i.workflow.version === 2);
  useEffect(() => { approve(false); approvePromotion(false); }, [inputRevision, expected, candidateId]);
  useEffect(() => () => { operation.current?.abort(); }, []);
  async function perform(kind: "review" | "shadow") {
    if (!approved || busy || operation.current) return;
    const stop = new AbortController();
    operation.current = stop;
    setController(stop); onBusy(true); setMessage(""); setOutput(undefined);
    let reviewReadStarted = false;
    try {
      const values = input();
      if (chosen.workflow.version !== 2 || !chosen.governance) throw new Error("Review the workflow contracts first");
      if (kind === "review") {
        if (!expected.trim()) throw new Error("Enter the independently reviewed expected output as JSON");
        const answer: unknown = JSON.parse(expected);
        canonical(answer);
        reviewReadStarted = true;
        const actual = await fresh(chosen, values, execute, stop.signal);
        stop.signal.throwIfAborted();
        setOutput(actual);
        if (canonical(actual) !== canonical(answer)) {
          throw new Error("Fresh output differs from the expected output. Review required.");
        }
        const review = await recordReview(chosen.workflow, chosen.governance,
          [{ id: crypto.randomUUID(), input: values, expected: answer }]);
        stop.signal.throwIfAborted();
        await update(chosen, { ...chosen.governance, review }, stop.signal);
        stop.signal.throwIfAborted();
        setMessage("Fresh read matched the reviewed expectation. Review recorded.");
      } else {
        if (!candidate?.governance || candidate.workflow.version !== 2) throw new Error("Select a sealed v2 candidate");
        const baselineSeal = chosen.governance.seal, candidateSeal = candidate.governance.seal;
        const a = await fresh(chosen, values, execute, stop.signal);
        const b = await fresh(candidate, values, execute, stop.signal);
        const result: ShadowResult = { baseline: baselineSeal.programFingerprint,
          candidate: candidateSeal.programFingerprint,
          contracts: await fingerprint([baselineSeal.contractsFingerprint, candidateSeal.contractsFingerprint]),
          input: await fingerprint(values), match: canonical(a) === canonical(b), baselineOutput: a, candidateOutput: b };
        stop.signal.throwIfAborted();
        setResults(old => [...old.filter(r => r.input !== result.input), result].slice(-100));
        setOutput(result);
        setMessage(result.match ? "Outputs agree on this input." : "Outputs differ. Candidate is not eligible.");
      }
    } catch (error) {
      if (reviewReadStarted && !stop.signal.aborted && chosen.governance) {
        try { await update(chosen, { seal: chosen.governance.seal }, stop.signal); }
        catch { /* A changed or deleted record must remain untouched. */ }
      }
      setMessage(error instanceof Error ? error.message : "Review failed.");
    }
    finally { operation.current = undefined; approve(false); setController(undefined); onBusy(false); }
  }
  async function promote() {
    if (!candidate?.governance || !chosen.governance || !promotionGate(results, 2, promotion).eligible || busy || operation.current) return;
    const stop = new AbortController();
    operation.current = stop; setController(stop); onBusy(true);
    try {
      const contracts = await fingerprint([chosen.governance.seal.contractsFingerprint, candidate.governance.seal.contractsFingerprint]);
      if (chosen.workflow.version !== 2 || candidate.workflow.version !== 2 ||
          !await sealMatches(chosen.workflow, chosen.governance?.seal) ||
          !await sealMatches(candidate.workflow, candidate.governance.seal) ||
          results.some(r => r.baseline !== chosen.governance?.seal.programFingerprint ||
            r.candidate !== candidate.governance?.seal.programFingerprint || r.contracts !== contracts)) throw new Error("Contracts changed. Repeat the comparison.");
      stop.signal.throwIfAborted();
      const governance: Governance = { ...candidate.governance, promotion: { baseline: results[0]!.baseline,
        candidate: results[0]!.candidate, inputs: results.map(r => r.input), approvedAt: Date.now() } };
      await update(candidate, governance, stop.signal);
      stop.signal.throwIfAborted();
      open({ ...candidate, governance });
    } catch (error) { setMessage(error instanceof Error ? error.message : "Approval failed."); }
    finally { operation.current = undefined; setController(undefined); onBusy(false); }
  }
  const eligibility = promotionGate(results, 2, promotion);
  return <article className="pad stack" aria-label="Workflow governance">
    <h2>Workflow governance</h2>
    <p>Last successful review · {reviewState(chosen.governance)}</p>
    {chosen.governance?.promotion && <small>Candidate approved on {new Date(chosen.governance.promotion.approvedAt).toLocaleString()}.</small>}
    <p>Revalidation compares fresh native reads with an independently reviewed expected output. Reviews expire after 24 hours.</p>
    <label>Expected output JSON<textarea aria-label="Expected output JSON" value={expected} maxLength={16384} disabled={busy}
      onChange={e => setExpected(e.target.value)} /></label>
    <button type="button" disabled={busy || !approved || !expected.trim()} onClick={() => void perform("review")}>Revalidate current input</button>
    <label>Shadow candidate<select value={candidateId} disabled={busy} onChange={e => { select(e.target.value); setResults([]); }}>
      <option value="">Select a sealed v2 workflow</option>
      {items.filter(i => i.id !== chosen.id && i.workflow.version === 2 && i.governance).map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
    </select></label>
    <p>Shadow reads the current workflow and candidate with the same input. Change the input and compare again to collect two distinct cases.</p>
    <button type="button" disabled={busy || !approved || !candidate} onClick={() => void perform("shadow")}>Run shadow comparison</button>
    <label className="row"><input type="checkbox" checked={approved} disabled={busy} onChange={e => approve(e.target.checked)} />
      I approve the fresh reads listed for this operation</label>
    <small>Current reads · {(() => { try { return grants(chosen).map(g => g.tool).join(", "); } catch { return "Unavailable"; } })()}</small>
    {candidate && <small>Candidate reads · {(() => { try { return grants(candidate).map(g => g.tool).join(", "); } catch { return "Unavailable"; } })()}</small>}
    {controller && <button type="button" onClick={() => controller.abort()}>Cancel governance reads</button>}
    <small>{results.length} distinct comparisons</small>
    <label className="row"><input type="checkbox" checked={promotion} disabled={busy || results.length < 2}
      onChange={e => approvePromotion(e.target.checked)} /> I approve the compared candidate for use</label>
    <button type="button" disabled={busy || !candidate || !eligibility.eligible} onClick={() => void promote()}>Approve and open candidate</button>
    {message && <p role="status">{message}</p>}
    {output !== undefined && <details open><summary>Observed output</summary><Json data={output} /></details>}
  </article>;
}
