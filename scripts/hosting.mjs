import assert from "node:assert/strict";
import { isIP } from "node:net";

export const names = ["guesthouse", "tours", "pizza"];
export const starterCommit = "7d00d2bb923befe3646601a513a8fcd0c816bb74";
export const workerPolicy = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";

export function httpsOrigin(value) {
  const url = new URL(value);
  const labels = url.hostname.split(".");
  if (url.protocol !== "https:" || (value !== url.origin && value !== url.origin + "/") ||
      labels.length < 2 || url.hostname.length > 253 || isIP(url.hostname) ||
      labels.some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ||
      ["localhost", "local", "internal", "invalid", "test"].includes(labels.at(-1)) ||
      labels[0] === "localhost" || url.port === "0") {
    throw new Error("Expected a canonical bare public HTTPS origin");
  }
  return url.origin;
}

export function readOrigins() {
  const origins = {};
  for (const name of names) {
    const key = "AGENTJIT_" + name.toUpperCase() + "_ORIGIN";
    try { origins[name] = httpsOrigin(process.env[key]); }
    catch { throw new Error("Set " + key + " to a canonical HTTPS origin without a path"); }
  }
  assert.equal(new Set(Object.values(origins)).size, 3, "Origins must be distinct");
  return origins;
}

export function discovery(manifest) {
  return ["/agent-manifest.json", "/agent-mcp.json", "/links.json",
    "/.well-known/nsdeploy.json", "/.well-known/nsdeploy-agent.json",
    ...manifest.networks.map(({ hocon }) => {
      assert.match(hocon, /^\.\/[a-z0-9_]+\.network\.json$/);
      return hocon.slice(1);
    })];
}

// Returns the vercel.json for one site. No path may receive the same header key
// from two rules, so the result never depends on how Vercel merges them.
export function vercelConfig(name, origins, manifest) {
  const rule = (source, key, value) => ({ source, headers: [{ key, value }] });
  // Dashboard and native consoles embed the participating sites. Peer bridges
  // also need to load inside a partner's frame. Keep unrelated ancestors out.
  const ancestors = "frame-ancestors 'self' " + names.filter(n => n !== name).map(n => origins[n]).join(" ");
  const metadata = discovery(manifest);
  const others = metadata.map(path => path.slice(1).replaceAll(".", "\\.") + "$").join("|");
  return {
    $schema: "https://openapi.vercel.sh/vercel.json",
    // Upload the verified files as they are. Vercel must not build or rename them.
    framework: null, installCommand: null, buildCommand: null, outputDirectory: ".", cleanUrls: false,
    headers: [
      { source: "/(.*)", headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Cache-Control", value: "no-cache" },
      ] },
      // Vercel adds a wildcard to every static file unless a rule replaces it.
      rule("/((?!" + others + ").*)", "Access-Control-Allow-Origin", origins[name]),
      ...metadata.map(path => rule(path, "Access-Control-Allow-Origin", "*")),
      rule("/runtime/sandbox-worker.js", "Content-Security-Policy", workerPolicy),
      ...["/", "/index.html", "/bridge/action-bridge.html"].map(path =>
        rule(path, "Content-Security-Policy", ancestors)),
      // Vercel serves the directory index with and without the trailing slash.
      ...(name === "guesthouse" ? ["/dashboard", "/dashboard/(.*)"].map(path =>
        rule(path, "Content-Security-Policy", "frame-ancestors 'none'")) : []),
    ],
  };
}

// The same header rules in Vercel's Build Output API form, for the builds that
// Vercel runs from the repository.
export function vercelRoutes(config) {
  return config.headers.map(({ source, headers }) => ({
    src: "^" + (source.includes("(") ? source : source.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) + "$",
    headers: Object.fromEntries(headers.map(({ key, value }) => [key, value])),
    continue: true,
  }));
}

// Deliberately support only the two kinds of source emitted above: an exact
// path, or a pattern with a group. check-vercel.mjs compares this with the
// routes that Vercel compiles.
export function configuredHeaders(config, path) {
  const result = new Headers();
  for (const {source, headers} of config.headers) {
    if (!(source.includes("(") ? new RegExp("^" + source + "$").test(path) : source === path)) continue;
    for (const {key, value} of headers) {
      assert(!result.has(key), "Two rules set " + key + " on " + path);
      result.set(key, value);
    }
  }
  return result;
}
