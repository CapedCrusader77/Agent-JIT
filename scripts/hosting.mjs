import assert from "node:assert/strict";
import { isIP } from "node:net";

export const names = ["guesthouse", "tours", "pizza"];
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

export function hostingSite(name, origins, manifest) {
  const rule = (source, key, value) => ({ source, headers: [{ key, value }] });
  // Dashboard and native consoles embed the participating sites. Peer bridges
  // also need to load inside a partner's frame. Keep unrelated ancestors out.
  const ancestors = "frame-ancestors 'self' " + names.filter(n => n !== name).map(n => origins[n]).join(" ");
  return {
    target: name, public: name,
    // The CLI's usual dotfile ignore would remove the discovery documents.
    ignore: [], cleanUrls: false,
    headers: [
      // Firebase's ** glob skips dot directories, including discovery.
      ...["**", "/.well-known/**"].map(source => ({ source, headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Cache-Control", value: "no-cache" },
      ] })),
      ...discovery(manifest).map(path => rule(path, "Access-Control-Allow-Origin", "*")),
      rule("/runtime/sandbox-worker.js", "Content-Security-Policy", workerPolicy),
      ...["/", "/index.html", "/bridge/action-bridge.html"].map(path =>
        rule(path, "Content-Security-Policy", ancestors)),
      ...(name === "guesthouse" ? [rule("/dashboard/**", "Content-Security-Policy", "frame-ancestors 'none'")] : []),
    ],
  };
}

// Deliberately support only the small subset of Firebase patterns emitted above.
export function configuredHeaders(config, path) {
  const result = new Headers();
  for (const {source, headers} of config.headers) {
    if ((source === "**" && !path.includes("/.")) || path === source ||
        (source.endsWith("/**") && path.startsWith(source.slice(0, -2)))) {
      for (const {key, value} of headers) result.append(key, value);
    }
  }
  return result;
}
