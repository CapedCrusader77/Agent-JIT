import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { configuredHeaders, discovery, httpsOrigin, names, readOrigins, vercelConfig, workerPolicy } from "./hosting.mjs";

const folder = "dist/deployment/";
const json = async file => JSON.parse(await readFile(folder + file, "utf8"));
const { guest, tours, pizza } = await json("origins.json");
export const origins = { guesthouse: guest, tours, pizza };
export const published = process.argv.includes("--public");
export const configs = Object.fromEntries(await Promise.all(names.map(async name => [name, await json(name + "/vercel.json")])));
const networks = { guesthouse: "tidewhistle_guesthouse", tours: "marrow_point_harbor_tours", pizza: "little_oven_pizza" };

// Pass compiled to check the headers from Vercel's own build output instead.
export async function verifyHosting(compiled) {
  assert(!(compiled && published));
  assert.equal(new Set(Object.values(origins).map(httpsOrigin)).size, 3);
  if (published) {
    assert.deepEqual(readOrigins(), origins, "Public verification requires explicit matching origins");
    for (const url of Object.values(origins)) {
      assert(!/(^|\.)example\.(com|org|net)$|\.example$/.test(new URL(url).hostname), "Replace placeholder hosts");
    }
  }
  for (const name of names) {
    const origin = origins[name];
    const peers = names.filter(key => key !== name);
    const config = configs[name];
    const manifest = await json(name + "/agent-manifest.json");
    assert.deepEqual(config, vercelConfig(name, origins, manifest));
    assert.equal(manifest.peer_policy.mode, "closed");
    assert.deepEqual([...manifest.allowed_peers].sort(), peers.map(p => origins[p]).sort());
    assert.equal(manifest.llm_router.mock, false);
    assert.equal(manifest.actions.bridge, "./bridge/action-bridge.html");
    assert.equal(manifest.actions.module, "./site-actions.js");
    assert.equal(manifest.networks.length, 1);
    const [network] = manifest.networks;
    assert.equal(network.name, networks[name]);
    assert.equal(network.hocon, "./" + network.name + ".network.json");
    assert.deepEqual(await json(name + "/.well-known/nsdeploy.json"), manifest.linking);
    assert.deepEqual(await json(name + "/.well-known/nsdeploy-agent.json"), manifest.agent_mcp);
    assert.deepEqual(await json(name + "/agent-mcp.json"), manifest.agent_mcp);
    const bridge = await json(name + "/bridge/agent-manifest.json");
    assert.equal(bridge.networks[0].name, network.name);
    assert.equal(bridge.actions.module, "./bridge-actions.js");
    const graph = JSON.stringify(await json(name + network.hocon.slice(1)));
    const callers = await readFile(folder + name + "/bridge/bridge-actions.js", "utf8");
    const html = await readFile(folder + name + "/index.html", "utf8");
    if (name === "guesthouse") assert(html.includes('id="agentjit-intro"'), "AgentJIT introduction");
    for (const peer of peers) {
      assert(graph.includes(JSON.stringify(origins[peer] + "/" + networks[peer])), name + " network peer " + peer);
      assert(callers.includes(JSON.stringify(origins[peer])), name + " bridge caller " + peer);
      assert(html.includes('href="' + origins[peer] + '/"'), name + " link " + peer);
    }
    const discoveryPaths = discovery(manifest);
    const paths = ["/", ...discoveryPaths, "/site.js", "/site-actions.js", "/agentjit-schema.js",
      name === "guesthouse" ? "/agentjit.js" : "/agentjit-" + name + ".js",
      "/bridge/agent-manifest.json", "/bridge/action-bridge.html", "/bridge/bridge-actions.js",
      "/runtime/sandbox-worker.js", "/THIRD-PARTY.txt"];
    if (name === "guesthouse") paths.push("/dashboard", "/dashboard/", "/dashboard/main.js", "/dashboard/main.css");
    for (const path of paths) {
      const index = path.endsWith("/") || path === "/dashboard";
      const local = await readFile(folder + name + path + (index ? "/index.html" : ""));
      const url = origin + path;
      const expected = configuredHeaders(config, path);
      let headers = expected;
      if (compiled) headers = compiled(name, path);
      if (published) {
        const res = await fetch(url, {redirect: "error", signal: AbortSignal.timeout(20000),
          headers: { Origin: origins[peers[0]] }});
        assert.equal(res.status, 200, url);
        assert(local.equals(Buffer.from(await res.arrayBuffer())), "Content differs from local release " + url);
        headers = res.headers;
        const mime = headers.get("content-type") || "";
        if (path.endsWith(".js")) assert.match(mime, /javascript/i, url);
        if (path.endsWith(".json")) assert.match(mime, /application\/json/i, url);
        if (path.endsWith(".css")) assert.match(mime, /text\/css/i, url);
        if (index || path.endsWith(".html")) assert.match(mime, /text\/html/i, url);
        if (path === "/" || path === "/bridge/action-bridge.html") {
          assert(!headers.has("x-frame-options"), "Framing blocked " + url);
        }
      }
      for (const [key,value] of expected) assert.equal(headers.get(key), value, url + " " + key);
      assert.equal(headers.get("access-control-allow-origin"), discoveryPaths.includes(path) ? "*" : origin, url);
      assert.equal(headers.get("x-content-type-options"), "nosniff", url);
      if (path === "/runtime/sandbox-worker.js") assert.equal(headers.get("content-security-policy"), workerPolicy);
      if (path.endsWith(".json") || path.startsWith("/bridge/") || path === "/") {
        assert.doesNotMatch(local.toString(), /http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])|https:\/\/(?:tidewhistle|harbortours|littleoven)\.example\.com/, url);
      }
    }
    const files = await readdir(folder + name, {recursive:true});
    assert(!files.some(path => /(?:^|[\\/])(?:\.env|\.git|tests|node_modules|agentjit-eval\.js)|\.map$/.test(path)));
    console.log(name, origin, paths.length, published ? "public responses matched" :
      compiled ? "compiled Vercel routes matched" : "local asset/header checks passed");
  }
}
