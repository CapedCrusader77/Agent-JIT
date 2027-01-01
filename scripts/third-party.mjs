import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const lock = JSON.parse(await readFile("package-lock.json", "utf8"));
const starter = await readFile(".upstream/agentic-web/LICENSE", "utf8");
const notices = [
  "AgentJIT demonstration — third-party notices",
  "Cognizant Agentic Web starter and runtime, Apache-2.0",
  "https://github.com/cognizant-ai-labs/agentic-web/tree/7d00d2bb923befe3646601a513a8fcd0c816bb74",
  "AgentJIT adapts the starter index, manifests, network descriptions and bridge scripts to bind the demo origins and load the local integration.",
  "See also /runtime/LICENSE.txt, /fonts/Fredoka-OFL.txt and /fonts/Nunito-OFL.txt.",
  starter,
];

async function dependencies(dashboard) {
  const result = [...notices];
  for (const [dir, pkg] of Object.entries(lock.packages)) {
    if (!dir || pkg.dev || (!dashboard && dir !== "node_modules/zod")) continue;
    const name = dir.slice("node_modules/".length);
    result.push(name + " " + pkg.version + " (" + pkg.license + ")");
    const files = (await readdir(dir)).filter(file => /^(license|licence|copying|ofl|notice)/i.test(file));
    if (!files.length && name === "react-compiler-runtime" && pkg.license === "MIT") {
      // Meta's compiler runtime is shipped separately from React.
      result.push(await readFile("node_modules/react/LICENSE", "utf8"));
    } else {
      if (!files.length) throw Error("Review missing third-party notice for " + name);
      for (const file of files) result.push(await readFile(join(dir, file), "utf8"));
    }
  }
  return result.join("\n\n");
}

export async function writeNotices(destination, name) {
  await writeFile(join(destination, "THIRD-PARTY.txt"), await dependencies(name === "guesthouse"));
}
