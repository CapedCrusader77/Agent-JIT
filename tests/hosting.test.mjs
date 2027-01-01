import { expect, test, vi } from "vitest";
import { configuredHeaders, httpsOrigin, readOrigins, vercelConfig, vercelRoutes } from "../scripts/hosting.mjs";

const origins = { guesthouse: "https://house.example.com", tours: "https://tours.example.com",
  pizza: "https://pizza.example.com" };

test("release origins must be distinct bare HTTPS names even after normalization", () => {
  for (const value of ["http://house.example.com", "https://127.0.0.1", "https://[::1]",
    "https://user@example.com", "https://x.local", "https://site.example.com/path",
    "https://site.example.com?token=value", "https://site.example.com#x", "https://site..example.com"]) {
    expect(() => httpsOrigin(value)).toThrow();
  }
  try {
    for (const [name, url] of Object.entries(origins)) vi.stubEnv("AGENTJIT_" + name.toUpperCase() + "_ORIGIN", url + "/");
    expect(readOrigins()).toEqual(origins);
    vi.stubEnv("AGENTJIT_PIZZA_ORIGIN", origins.tours);
    expect(() => readOrigins()).toThrow(/distinct/);
  } finally { vi.unstubAllEnvs(); }
});

test("each Vercel site exposes only discovery metadata to cross-origin fetches", () => {
  for (const name of Object.keys(origins)) {
    const config = vercelConfig(name, origins, { networks: [{hocon: "./example.network.json"}] });
    const headers = path => configuredHeaders(config, path);
    expect(config).toMatchObject({ framework: null, buildCommand: null, outputDirectory: ".", cleanUrls: false });
    expect(headers("/.well-known/nsdeploy.json").get("cache-control")).toBe("no-cache");
    for (const path of ["/agent-manifest.json", "/agent-mcp.json", "/links.json",
      "/.well-known/nsdeploy-agent.json", "/.well-known/nsdeploy.json", "/example.network.json"])
      expect(headers(path).get("access-control-allow-origin")).toBe("*");
    for (const path of ["/", "/site-actions.js", "/bridge/agent-manifest.json", "/private.network.json",
      "/example.network.json.js", "/x/agent-manifest.json"])
      expect(headers(path).get("access-control-allow-origin")).toBe(origins[name]);
    expect(headers("/runtime/sandbox-worker.js").get("content-security-policy"))
      .toBe("default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'");
    const policy = headers("/bridge/action-bridge.html").get("content-security-policy");
    expect(policy).toContain("frame-ancestors 'self'");
    expect(policy).not.toContain("*");
    for (const [peer, url] of Object.entries(origins)) if (peer !== name) expect(policy).toContain(url);
    for (const path of ["/dashboard", "/dashboard/", "/dashboard/main.js"])
      expect(headers(path).get("content-security-policy")).toBe(name === "guesthouse" ? "frame-ancestors 'none'" : null);
  }
});

test("repository builds on Vercel send the same headers as the prepared configuration", () => {
  for (const name of Object.keys(origins)) {
    const config = vercelConfig(name, origins, { networks: [{hocon: "./example.network.json"}] });
    const routes = vercelRoutes(config);
    for (const path of ["/", "/index.html", "/dashboard", "/dashboard/", "/dashboard/main.js", "/links.json",
      "/linksXjson", "/.well-known/nsdeploy.json", "/example.network.json", "/runtime/sandbox-worker.js"]) {
      const headers = new Headers();
      for (const route of routes) if (new RegExp(route.src).test(path)) {
        expect(route.continue).toBe(true);
        for (const [key, value] of Object.entries(route.headers)) headers.set(key, value);
      }
      expect([...headers]).toEqual([...configuredHeaders(config, path)]);
    }
  }
});
