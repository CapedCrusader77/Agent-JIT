import { z } from "zod";
import { runProgram, prepareProgram, programSchema, type Catalog, type Dispatch, type Permission, type Program } from "../schema-compiler";

// Canonical JSON rejects non-JSON values and accessors before producing an identity.
export function canonical(value: unknown): string {
  const seen = new Set<object>();
  let nodes = 0;
  let chars = 0;
  function visit(v: unknown, depth = 0): unknown {
    if (typeof v === "string") chars += v.length;
    if (++nodes > 20000 || depth > 32 || chars > 2000000 || (typeof v === "string" && v.length > 1000000))
      throw new Error("JSON bounds exceeded");
    if (v === null || typeof v === "string" || typeof v === "boolean") return v;
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (!v || typeof v !== "object" || seen.has(v)) throw new Error("Expected acyclic JSON");
    seen.add(v);
    let result: unknown;
    if (Array.isArray(v)) {
      if (Object.keys(v).length !== v.length) throw new Error("Invalid JSON array");
      result = Array.from({ length: v.length }, (_, i) => {
        const d = Object.getOwnPropertyDescriptor(v, String(i));
        if (!d || !("value" in d)) throw new Error("Invalid JSON array");
        return visit(d.value, depth + 1);
      });
    } else {
      if (Object.getPrototypeOf(v) !== Object.prototype && Object.getPrototypeOf(v) !== null)
        throw new Error("Expected JSON object");
      result = Object.fromEntries(Object.keys(v).sort().map(k => {
        chars += k.length;
        if (chars > 2000000) throw new Error("JSON bounds exceeded");
        const d = Object.getOwnPropertyDescriptor(v, k);
        if (!d || !("value" in d)) throw new Error("Invalid JSON property");
        return [k, visit(d.value, depth + 1)];
      }));
    }
    seen.delete(v);
    return result;
  }
  return JSON.stringify(visit(value));
}

export async function fingerprint(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(canonical(value));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}

export type Descriptor = {
  tool: string; origin: string; effect: "read" | "write" | "irreversible";
  version: string; inputSchema: unknown; outputSchema: unknown; policy: unknown;
};
export type Reviewed = Readonly<Record<string, Descriptor>>;
export type LiveDescriptor = (tool: string) => Promise<Descriptor | undefined> | Descriptor | undefined;
export type Drift = { state: "matched" | "missing" | "changed"; tool: string; reviewed?: string; live?: string };

// The host supplies the live descriptor from its native registry at dispatch.
// Version covers behavior that a JSON schema cannot describe.
export async function detectDrift(tool: string, reviewed: Reviewed, live: LiveDescriptor): Promise<Drift> {
  const expected = Object.hasOwn(reviewed, tool) ? reviewed[tool] : undefined;
  const current = await live(tool);
  if (!expected || !current) return { state: "missing", tool };
  const [a, b] = await Promise.all([fingerprint(expected), fingerprint(current)]);
  return { state: a === b && expected.tool === tool && current.tool === tool ? "matched" : "changed",
    tool, reviewed: a, live: b };
}

export function describeCatalog(catalog: Catalog, versions: Record<string, string>): Reviewed {
  return Object.fromEntries(Object.entries(catalog).map(([tool, c]) => {
    if (!versions[tool]) throw new Error("Missing reviewed behavior version: " + tool);
    return [tool, { tool, origin: c.origin, effect: c.effect, version: versions[tool]!,
      inputSchema: z.toJSONSchema(c.args, { io: "input" }),
      outputSchema: z.toJSONSchema(c.result, { io: "output" }), policy: c.lists ?? {} }];
  }));
}

// Recheck after permission and immediately before every dispatch. The host
// remains responsible for atomic native dispatch and its own authorization.
export type ProgramSeal = { programFingerprint: string; contractsFingerprint: string };

// Call only during review, then persist the seal alongside the program in
// trusted storage. Loading an old program must never create a new seal.
export async function sealProgram(program: Program, reviewed: Reviewed): Promise<ProgramSeal> {
  const stableProgram = programSchema.parse(program);
  const contracts = JSON.parse(canonical(subset(stableProgram, reviewed))) as Reviewed;
  return { programFingerprint: await fingerprint(stableProgram), contractsFingerprint: await fingerprint(contracts) };
}

export async function runReviewedProgram(program: Program, input: unknown, catalog: Catalog,
  reviewed: Reviewed, live: LiveDescriptor, permit: Permission, dispatch: Dispatch, seal: ProgramSeal): Promise<unknown> {
  const stableProgram = programSchema.parse(program);
  const stableReviewed = JSON.parse(canonical(subset(stableProgram, reviewed))) as Reviewed;
  const savedSeal = seal && { ...seal };
  const current = await sealProgram(stableProgram, stableReviewed);
  if (!savedSeal || savedSeal.programFingerprint !== current.programFingerprint || savedSeal.contractsFingerprint !== current.contractsFingerprint)
    throw new Error("Program or reviewed contracts changed; review required");
  return runProgram(stableProgram, input, catalog, permit, async (tool, args, origin) => {
    const expected = stableReviewed[tool];
    const contract = catalog[tool];
    if (!expected || !contract || expected.effect !== "read" || expected.origin !== origin)
      throw new Error("Missing reviewed read: " + tool);
    const local = describeCatalog({ [tool]: contract }, { [tool]: expected.version });
    if (canonical(local[tool]) !== canonical(expected) ||
        (await detectDrift(tool, stableReviewed, live)).state !== "matched")
      throw new Error("Contract drift or missing reviewed read: " + tool);
    return dispatch(tool, args, origin);
  });
}

export type RevalidationCase = { id: string; input: unknown; expected: unknown };
export type ReviewEvidence = ProgramSeal & { reviewedAt: number; cases: RevalidationCase[] };
const digestSchema = z.string().regex(/^[a-f0-9]{64}$/);
const reviewSchema = z.strictObject({ programFingerprint: digestSchema, contractsFingerprint: digestSchema,
  reviewedAt: z.int().nonnegative(), cases: z.array(z.strictObject({ id: z.string().min(1).max(80),
    input: z.unknown(), expected: z.unknown() })).min(1).max(10) });
export type ValidationResult = { state: "valid" | "stale" | "missing" | "failed"; passed: string[]; failed?: string };
function toolsOf(program: Program): string[] {
  return [...new Set(program.steps.flatMap(s => s.op === "call" ? [s.tool] : []))].sort();
}
function subset(program: Program, reviewed: Reviewed) {
  return Object.fromEntries(toolsOf(program).map(t => {
    const d = Object.hasOwn(reviewed, t) ? reviewed[t] : undefined;
    if (!d || d.effect !== "read" || d.tool !== t) throw new Error("Missing reviewed read");
    return [t, d];
  }));
}
// Evidence must be stored by a trusted reviewer. This helper binds the exact
// program and descriptors, while expected outcomes remain reviewer supplied.
export async function bindReview(program: Program, reviewed: Reviewed, cases: RevalidationCase[],
  reviewedAt = Date.now()): Promise<ReviewEvidence> {
  if (!cases.length || cases.length > 10 || new Set(cases.map(c => c.id)).size !== cases.length ||
      cases.some(c => !c.id || c.id.length > 80) || !Number.isSafeInteger(reviewedAt) || reviewedAt < 0)
    throw new Error("Require distinct reviewed cases");
  const stableCases = JSON.parse(canonical(cases)) as RevalidationCase[];
  const seal = await sealProgram(program, reviewed);
  return { ...seal, reviewedAt, cases: stableCases };
}

export async function revalidate(program: Program, evidence: ReviewEvidence | undefined, catalog: Catalog,
  reviewed: Reviewed, live: LiveDescriptor, permit: Permission, dispatch: Dispatch,
  options: { now?: number; maxAgeMs: number }): Promise<ValidationResult> {
  const passed: string[] = [];
  if (!evidence) return { state: "missing", passed };
  try {
    const snapshot = reviewSchema.parse(JSON.parse(canonical(evidence))) as ReviewEvidence;
    if (new Set(snapshot.cases.map(c => c.id)).size !== snapshot.cases.length) return { state: "failed", passed };
    const stableProgram = programSchema.parse(program);
    const now = options.now ?? Date.now();
    if (!Number.isFinite(now) || !Number.isFinite(options.maxAgeMs) || options.maxAgeMs < 0 ||
        snapshot.reviewedAt > now || now - snapshot.reviewedAt > options.maxAgeMs ||
        snapshot.programFingerprint !== await fingerprint(stableProgram) ||
        snapshot.contractsFingerprint !== await fingerprint(subset(stableProgram, reviewed)))
      return { state: "stale", passed };
    for (const item of snapshot.cases) {
      prepareProgram(stableProgram, item.input, catalog);
      const actual = await runReviewedProgram(stableProgram, item.input, catalog, reviewed, live, permit, dispatch, snapshot);
      if (canonical(actual) !== canonical(item.expected)) return { state: "failed", passed, failed: item.id };
      passed.push(item.id);
    }
    return { state: "valid", passed };
  } catch { return { state: "failed", passed }; }
}

// Both paths independently request permission for every read. No runtime
// activation, model or write capability is accepted by this interface.
export async function shadowCompare(options: {
  baseline: Program; candidate: Program; input: unknown; catalog: Catalog; reviewed: Reviewed;
  live: LiveDescriptor; permit: Permission; dispatch: Dispatch; baselineSeal: ProgramSeal; candidateSeal: ProgramSeal;
}) {
  const { catalog, live, permit, dispatch } = options;
  const baseline = programSchema.parse(options.baseline);
  const candidate = programSchema.parse(options.candidate);
  const input = JSON.parse(canonical(options.input)) as unknown;
  const reviewed = JSON.parse(canonical(options.reviewed)) as Reviewed;
  const baselineSeal = { ...options.baselineSeal }, candidateSeal = { ...options.candidateSeal };
  const identity = { baseline: await fingerprint(baseline), candidate: await fingerprint(candidate),
    contracts: await fingerprint([subset(baseline, reviewed), subset(candidate, reviewed)]) };
  const [expectedBaseline, expectedCandidate] = await Promise.all([sealProgram(baseline, reviewed), sealProgram(candidate, reviewed)]);
  if (canonical(expectedBaseline) !== canonical(baselineSeal) || canonical(expectedCandidate) !== canonical(candidateSeal))
    throw new Error("Program or reviewed contracts changed; review required");
  const a = JSON.parse(canonical(await runReviewedProgram(baseline, input, catalog, reviewed, live, permit, dispatch, baselineSeal))) as unknown;
  const b = JSON.parse(canonical(await runReviewedProgram(candidate, input, catalog, reviewed, live, permit, dispatch, candidateSeal))) as unknown;
  return { ...identity, input: await fingerprint(input), match: canonical(a) === canonical(b), baselineOutput: a, candidateOutput: b };
}
export type ShadowResult = Awaited<ReturnType<typeof shadowCompare>>;
// Advisory only. Caller-supplied comparisons and approval are not authenticated.
// The host must independently verify evidence and reviewer authority before promotion.
export function promotionGate(results: ShadowResult[], minimum: number, approved: boolean) {
  if (!Number.isInteger(minimum) || minimum < 1 || !results.length) return { eligible: false, reason: "Missing comparisons" };
  const first = results[0]!;
  if (results.some(r => !r.match || r.baseline !== first.baseline || r.candidate !== first.candidate ||
      r.contracts !== first.contracts) || new Set(results.map(r => r.input)).size < minimum)
    return { eligible: false, reason: "Insufficient or inconsistent comparisons" };
  return approved === true ? { eligible: true, reason: "Reviewed comparisons" } : { eligible: false, reason: "Approval required" };
}
