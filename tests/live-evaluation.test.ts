import { afterEach, describe, expect, it, vi } from "vitest";
import { live } from "../benchmarks/live";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
describe("live evaluation authorization", () => {
  it("previews a bounded cost without making a request", async () => {
    vi.stubEnv("AGENTJIT_LIVE_LIMIT", "2");
    vi.stubEnv("AGENTJIT_INPUT_USD_PER_MILLION", "1");
    vi.stubEnv("AGENTJIT_OUTPUT_USD_PER_MILLION", "2");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const plan = await live([]);
    expect(plan).toMatchObject({ mode: "dry_run", requests: 2 });
    expect(plan.estimatedUsd).toBeGreaterThan(0);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("refuses execution without a budget and rejects insecure endpoints", async () => {
    vi.stubEnv("AGENTJIT_PROVIDER_KEY", "test-placeholder");
    vi.stubEnv("AGENTJIT_MAX_USD", "0");
    vi.stubEnv("AGENTJIT_INPUT_USD_PER_MILLION", "1");
    vi.stubEnv("AGENTJIT_OUTPUT_USD_PER_MILLION", "2");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await expect(live(["--execute"])).rejects.toThrow("budget");
    vi.stubEnv("AGENTJIT_PROVIDER_URL", "http://example.com/v1");
    await expect(live([])).rejects.toThrow("HTTPS");
    expect(fetch).not.toHaveBeenCalled();
  });
});
