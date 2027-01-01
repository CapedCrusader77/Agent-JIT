import { z } from "zod";
import { demoCatalog } from "../packages/schema-compiler/catalog";
import type { Program } from "../packages/schema-compiler";
import { bindReview, canonical, describeCatalog, fingerprint, sealProgram,
  type ProgramSeal, type ReviewEvidence } from "../packages/governance";
import pins from "../packages/agentic-web-adapter/native-pins.json";

const nativeNames: Record<string, keyof typeof pins> = {
  website_search_rooms: "search_rooms", website_quote_stay: "quote_stay",
  website_find_departures: "find_departures", website_get_restaurant_state: "get_restaurant_state",
};
// The native adapter checks these pins again before dispatch. Include the pin
// identity in each reviewed contract so saved programs notice a pin update.
export async function demoReview() {
  const versions = Object.fromEntries(await Promise.all(Object.keys(demoCatalog).map(async tool => {
    const name = nativeNames[tool];
    if (!name || !pins[name]) throw new Error("Unreviewed native tool");
    return [tool, "demo-v1:" + await fingerprint(pins[name])];
  })));
  return describeCatalog(demoCatalog, versions);
}
export type Governance = { seal: ProgramSeal; review?: ReviewEvidence; promotion?: {
  baseline: string; candidate: string; inputs: string[]; approvedAt: number;
} };
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const sealSchema = z.strictObject({ programFingerprint: digest, contractsFingerprint: digest });
export const governanceSchema = z.strictObject({ seal: sealSchema, review: sealSchema.extend({
  reviewedAt: z.int().nonnegative(), cases: z.array(z.strictObject({ id: z.string().min(1).max(80),
    input: z.unknown(), expected: z.unknown() })).min(1).max(10),
}).optional(), promotion: z.strictObject({ baseline: digest, candidate: digest,
  inputs: z.array(digest).min(2).max(100), approvedAt: z.int().nonnegative() }).optional() });
export const reviewMaxAge = 24 * 60 * 60 * 1000;
export async function currentSeal(program: Program) { return sealProgram(program, await demoReview()); }
export async function sealMatches(program: Program, seal?: ProgramSeal) {
  if (!seal) return false;
  try { return canonical(await currentSeal(program)) === canonical(seal); } catch { return false; }
}
export async function recordReview(program: Program, governance: Governance,
  cases: ReviewEvidence["cases"]) {
  if (!await sealMatches(program, governance.seal)) throw new Error("Contract review required");
  return bindReview(program, await demoReview(), cases);
}
export function reviewState(governance?: Governance, now = Date.now()) {
  const review = governance?.review;
  if (!review) return "Requires review";
  if (review.programFingerprint !== governance.seal.programFingerprint ||
      review.contractsFingerprint !== governance.seal.contractsFingerprint) return "Requires review";
  if (review.reviewedAt > now || now - review.reviewedAt > reviewMaxAge) return "Expired";
  return "Valid";
}
