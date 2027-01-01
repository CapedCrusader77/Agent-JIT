import { type Catalog, type Dispatch, type Permission, type RecordedCall } from "../schema-compiler";
import { canonical, detectDrift, describeCatalog, fingerprint, runReviewedProgram, sealProgram,
  type LiveDescriptor, type ProgramSeal, type Reviewed } from "../governance";
import { programSchema, type Program } from "../schema-compiler";

export type BaselineRead = (tool: string, args: unknown) => Promise<unknown>;
export type HostBaseline = {
  id: string; version: string; tools: string[];
  run: (input: unknown, read: BaselineRead) => Promise<unknown>;
};
function baselineDescription(baseline: HostBaseline, reviewed: Reviewed) {
  if (!baseline.id || !baseline.version || !baseline.tools.length ||
      new Set(baseline.tools).size !== baseline.tools.length) throw new Error("Invalid baseline");
  const tools = Object.fromEntries([...baseline.tools].sort().map(tool => {
    const d = Object.hasOwn(reviewed, tool) ? reviewed[tool] : undefined;
    if (!d || d.tool !== tool || d.effect !== "read") throw new Error("Missing reviewed baseline read");
    return [tool, d];
  }));
  return { id: baseline.id, version: baseline.version, tools };
}

// Review and persist this fingerprint with the baseline version.
export async function sealHostBaseline(baseline: HostBaseline, reviewed: Reviewed) {
  return fingerprint(baselineDescription(baseline, reviewed));
}

// The callback is trusted host code. Its only supplied capability is the
// restricted read function. A host must ensure the callback has no ambient
// write or model capabilities of its own.
export async function shadowAgainstHost(options: {
  baseline: HostBaseline; baselineSeal: string; candidate: Program; candidateSeal: ProgramSeal;
  input: unknown; catalog: Catalog; reviewed: Reviewed; live: LiveDescriptor;
  permit: Permission; dispatch: Dispatch;
}) {
  const { catalog, live, permit, dispatch } = options;
  const baseline: HostBaseline = { id: options.baseline.id, version: options.baseline.version,
    tools: [...options.baseline.tools], run: options.baseline.run };
  const candidate = programSchema.parse(options.candidate);
  const reviewed = JSON.parse(canonical(options.reviewed)) as Reviewed;
  const candidateSeal = { ...options.candidateSeal };
  const baselineSeal = options.baselineSeal;
  const input = JSON.parse(canonical(options.input)) as unknown;
  const description = JSON.parse(canonical(baselineDescription(baseline, reviewed))) as ReturnType<typeof baselineDescription>;
  const baselineId = await fingerprint(description);
  if (baselineId !== baselineSeal) throw new Error("Baseline review required");
  const candidateId = await sealProgram(candidate, reviewed);
  if (candidateId.programFingerprint !== candidateSeal.programFingerprint ||
      candidateId.contractsFingerprint !== candidateSeal.contractsFingerprint)
    throw new Error("Candidate review required");
  const previous: RecordedCall[] = [];
  let active = true;
  let reading = false;
  const pending = new Set<Promise<unknown>>();
  const performRead: BaselineRead = async (tool, raw) => {
    if (!active || reading || !Object.hasOwn(description.tools, tool)) throw new Error("Baseline read unavailable");
    reading = true;
    try {
    const expected = description.tools[tool]!;
    const c = catalog[tool];
    if (!c || c.effect !== "read" || c.origin !== expected.origin ||
        canonical(describeCatalog({ [tool]: c }, { [tool]: expected.version })[tool]) !== canonical(expected))
      throw new Error("Baseline catalog changed");
    const args = c.args.parse(raw);
    c.validateArgs?.(args, previous);
    if (!await permit(tool, expected.origin)) throw new Error("Permission declined");
    if (!active || catalog[tool] !== c ||
        canonical(describeCatalog({ [tool]: c }, { [tool]: expected.version })[tool]) !== canonical(expected) ||
        (await detectDrift(tool, description.tools, live)).state !== "matched")
      throw new Error("Baseline contract changed");
    // The host may have returned while the live descriptor was being fetched.
    if (!active || catalog[tool] !== c || c.effect !== "read" || c.origin !== expected.origin ||
        canonical(describeCatalog({ [tool]: c }, { [tool]: expected.version })[tool]) !== canonical(expected))
      throw new Error("Baseline read unavailable");
    const result = c.result.parse(await dispatch(tool, args, expected.origin));
    c.validate?.(args, result, previous);
    previous.push({ tool, args, result });
    return result;
    } finally { reading = false; }
  };
  const read: BaselineRead = (tool, raw) => {
    const task = performRead(tool, raw);
    pending.add(task);
    void task.then(() => pending.delete(task), () => pending.delete(task));
    return task;
  };
  let a: unknown;
  try { a = JSON.parse(canonical(await baseline.run(JSON.parse(canonical(input)), read))) as unknown; }
  finally {
    active = false;
    if (pending.size) {
      await Promise.allSettled([...pending]);
      throw new Error("Baseline returned with pending reads");
    }
  }
  const b = JSON.parse(canonical(await runReviewedProgram(candidate, input, catalog, reviewed, live, permit, dispatch, candidateSeal))) as unknown;
  return { baseline: baselineId, candidate: candidateId.programFingerprint,
    contracts: await fingerprint([description.tools, candidateId.contractsFingerprint]),
    input: await fingerprint(input), match: canonical(a) === canonical(b), baselineOutput: a, candidateOutput: b };
}
