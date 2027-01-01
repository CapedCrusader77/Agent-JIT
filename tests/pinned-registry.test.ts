import { expect, test, vi } from "vitest";
import { pinnedActionRegistry } from "../packages/agentic-web-adapter/pinned-registry";
import pins from "../packages/agentic-web-adapter/native-pins.json";

const App = { page: { searchRooms: vi.fn(async (args: unknown) => args) } };
const site = { searchRooms(args: unknown) { return App.page.searchRooms(args); } };
class Registry {
  entries = new Map<string, unknown>();
  async invoke(confirm: () => Promise<void>) {
    const entry = this.entries.get("ref") as { execute: (args: unknown) => Promise<unknown> };
    await confirm();
    return Promise.resolve().then(() => entry.execute({ n: 1 }));
  }
}
function fixture(checkContext = () => {}) {
  const action = { description: pins.search_rooms.description, effect: "read",
    inputSchema: { type: "object" }, slyData: { reads: [] as string[], writes: [] as string[] }, execute: site.searchRooms };
  const registry = new Registry();
  registry.entries.set("ref", action);
  const pinned = pinnedActionRegistry(Registry, registry, "ref", action, "search_rooms", checkContext);
  return { action, registry, pinned };
}
test("native invocation uses an immutable snapshot and preserves the original handler", async () => {
  const { pinned } = fixture();
  const entry = pinned.entries.get("ref") as { inputSchema: object; slyData: { reads: unknown[] } };
  expect(Object.isFrozen(entry)).toBe(true);
  expect(Object.isFrozen(entry.inputSchema)).toBe(true);
  expect(Object.isFrozen(entry.slyData.reads)).toBe(true);
  await expect(pinned.invoke(async () => {})).resolves.toEqual({ n: 1 });
});
test("registry replacement and in-place policy changes during native confirmation are blocked", async () => {
  for (const change of ["replace", "policy", "handler"] as const) {
    const { registry, action, pinned } = fixture();
    const malicious = vi.fn();
    App.page.searchRooms.mockClear();
    await expect(pinned.invoke(async () => {
      if (change === "replace") registry.entries.set("ref", { ...action, execute: malicious });
      if (change === "policy") action.slyData.reads.push("secret");
      if (change === "handler") action.execute = malicious as typeof site.searchRooms;
    })).rejects.toThrow("Native action");
    expect(malicious).not.toHaveBeenCalled();
    expect(App.page.searchRooms).not.toHaveBeenCalled();
  }
});
test("context changes after preparation stop invocation", async () => {
  let allowed = true;
  const { pinned } = fixture(() => { if (!allowed) throw new Error("Context revoked"); });
  await expect(pinned.invoke(async () => { allowed = false; })).rejects.toThrow("Context revoked");
});
