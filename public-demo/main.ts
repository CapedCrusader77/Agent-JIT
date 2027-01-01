import { compileProgram, runProgram, type Catalog, type Evidence, type Program } from "../packages/schema-compiler";
import { demoCatalog } from "../packages/schema-compiler/catalog";

type Family = "guesthouse" | "tours" | "pizza";
const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const family = el<HTMLSelectElement>("family");
const scenario = el<HTMLSelectElement>("scenario");
const compile = el<HTMLButtonElement>("compile");
const run = el<HTMLButtonElement>("run");
const compileStatus = el("compile-status");
const runStatus = el("run-status");
const programView = el("program");
const inputs = el("inputs");
const dialog = el<HTMLDialogElement>("permission");
// This playground has its own local fixture host. Native site adapters remain
// in the full application and are never called by this page.
const catalog: Catalog = Object.fromEntries(Object.entries(demoCatalog).map(([name, contract]) =>
  [name, { ...contract, origin: location.origin }]));
let examples: Record<Family, Evidence[]>;
let program: Program | undefined;
let current: Family = "guesthouse";
let busy = false;

function futureDay() {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 14);
  return d.toISOString().slice(0, 10);
}
function field(label: string, id: string, type: string, value: string, min?: string, max?: string) {
  const wrapper = document.createElement("label");
  const input = document.createElement("input");
  input.id = id; input.type = type; input.value = value;
  if (min) input.min = min;
  if (max) input.max = max;
  wrapper.append(label, input); inputs.append(wrapper);
}
function reset() {
  program = undefined; run.disabled = true; inputs.replaceChildren();
  compileStatus.textContent = ""; runStatus.textContent = "";
  programView.textContent = "Compile examples to see the inferred steps.";
  if (family.value === "guesthouse") {
    field("Arrival", "day", "date", futureDay());
    field("Nights", "nights", "number", "2", "1", "14");
    field("Guests", "people", "number", "2", "1", "4");
  } else if (family.value === "tours") {
    field("Departure date", "day", "date", futureDay());
    field("Adults", "people", "number", "2", "1", "50");
  }
}
function value(id: string) { return el<HTMLInputElement>(id).value; }
function inputValues() {
  if (current === "guesthouse") return { arrival: value("day"), nights: Number(value("nights")), party: Number(value("people")) };
  if (current === "tours") return { day: value("day"), people: Number(value("people")) };
  return {};
}
function ask(tool: string, origin: string) {
  el("permission-detail").textContent = `Allow ${tool} on the local fixture host (${origin})? This read uses synthetic data.`;
  return new Promise<boolean>(resolve => {
    dialog.returnValue = "";
    dialog.onclose = () => resolve(dialog.returnValue === "allow");
    dialog.showModal();
  });
}
el("allow").onclick = () => dialog.close("allow");
el("decline").onclick = () => dialog.close("decline");
family.onchange = reset;
compile.onclick = async () => {
  if (busy || !examples) return;
  busy = true; family.disabled = true; compile.disabled = true; run.disabled = true;
  program = undefined; current = family.value as Family;
  try {
    const rows = examples[current];
    program = await compileProgram(rows.slice(0, -1), rows.slice(-1), catalog);
    programView.textContent = JSON.stringify(program, null, 2);
    compileStatus.textContent = `Compiled from ${rows.length - 1} training examples and one held out example.`;
    run.disabled = false;
  } catch (error) {
    compileStatus.textContent = "Compilation rejected: " + String(error);
    programView.textContent = "No program produced.";
  } finally { busy = false; family.disabled = false; compile.disabled = false; }
};
run.onclick = async () => {
  if (!program || busy) return;
  busy = true; run.disabled = true; compile.disabled = true; family.disabled = true; scenario.disabled = true;
  const mode = scenario.value;
  // Generate a new inventory for this run. The quote uses the search receipt's prices.
  const rooms = ["harbor-view", "lantern", "garden", "net-loft"].map((roomId, i) => ({
    roomId, sleeps: 4, priceCents: mode === "tie" ? [12000, 12000, 17000, 19000][i]! : [18000, 16000, 11500, 14500][i]!,
  }));
  const departures = ["a", "b", "c"].map((tourId, i) => ({ tourId,
    time: ["09:00", "11:00", "15:00"][i]!, placesLeft: 20,
    priceCents: mode === "tie" ? [1200, 1200, 1800][i]! : [1800, 1400, 1100][i]!,
  }));
  const menu = ["margherita", "pepperoni", "garden", "vegan"].map((id, i) => ({ id,
    priceCents: mode === "tie" ? [1200, 1200, 1400, 1500][i]! : [1450, 1390, 1050, 1500][i]!,
  }));
  const reads: string[] = [];
  try {
    const result = await runProgram(program, inputValues(), catalog, ask, async (tool, args) => {
      reads.push(tool);
      if (tool === "website_search_rooms") return { rooms: mode === "empty" ? [] : rooms };
      if (tool === "website_quote_stay") {
        const room = rooms.find(r => r.roomId === (args as { roomId: string }).roomId);
        if (!room) throw new Error("Room unavailable");
        return { totalCents: room.priceCents };
      }
      if (tool === "website_find_departures") return { departures: mode === "empty" ? [] : departures };
      if (tool === "website_get_restaurant_state") return { menu: mode === "empty" ? [] : menu };
      throw new Error("Tool not available");
    });
    runStatus.textContent = `Completed · ${reads.length} local reads · 0 model calls · Result ${JSON.stringify(result)}`;
  } catch (error) {
    runStatus.textContent = `Safely stopped · ${reads.length} local reads · ${String(error)}`;
  } finally {
    busy = false; run.disabled = false; compile.disabled = false; family.disabled = false; scenario.disabled = false;
  }
};
reset();
compile.disabled = true;
fetch("./training.json").then(r => { if (!r.ok) throw new Error("Examples unavailable"); return r.json(); })
  .then(data => { examples = data as Record<Family, Evidence[]>; compile.disabled = false; })
  .catch(() => { compileStatus.textContent = "Could not load reviewed examples."; });
