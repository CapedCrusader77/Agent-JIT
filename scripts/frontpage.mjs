import { readFile } from "node:fs/promises";
import { join } from "node:path";

// The guesthouse page comes from the pinned starter, which stays unmodified.
// AgentJIT adds its introduction when the page is served or packaged. It has to
// be this page: the introduction sits with the agent that visitors and the
// conformance check use.
const intro = await readFile(join(import.meta.dirname, "../frontpage/intro.html"), "utf8");

export function addFrontPage(html) {
  if (!html.includes("<body>")) throw new Error("The guesthouse page has no <body> to add the introduction to");
  return html.replace("<body>", () => "<body>\n" + intro);
}
