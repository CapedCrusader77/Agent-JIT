import { test, expect } from "@playwright/test";
import { compileProgram, type Evidence } from "../packages/schema-compiler";
import { demoCatalog } from "../packages/schema-compiler/catalog";
import { tours } from "../packages/trace-recorder/schema";

test("inferred Tours selection runs through the native read dispatcher", async ({ page }) => {
  const evidence: Evidence[] = Array.from({ length: 5 }, (_, i) => {
    const date = "2035-06-0" + (i + 1);
    const departures = [
      { tourId: "a", time: "09:00", placesLeft: 4, priceCents: 3000 + i * 10 },
      { tourId: "b", time: "11:00", placesLeft: 9, priceCents: 5000 - i * 40 },
      { tourId: "c", time: "15:00", placesLeft: 2, priceCents: 2000 + i * 500 },
    ];
    return { id: "tour" + i, input: { day: date, people: i + 1 }, consent: [], status: "ok",
      calls: [{ tool: "website_find_departures", args: { date, adults: i + 1, children: 0, under4s: 0 },
        result: { departures } }], output: [...departures].sort((a, b) => a.priceCents - b.priceCents)[0]!.tourId };
  });
  const program = await compileProgram(evidence.slice(0, 4), evidence.slice(4), demoCatalog);
  await page.goto(tours + "/");
  const date = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
  const result = await page.evaluate(async ({ program, date }) => {
    const schemaUrl = "/agentjit-schema.js", siteUrl = "/site.js", appUrl = "/js/app.js";
    const jit = await import(schemaUrl);
    const { AssistantMount } = await import(siteUrl);
    const { App } = await import(appUrl);
    const value = await jit.executeSchemaProgram(program, { day: date, people: 2 }, AssistantMount.engine, async () => true);
    const raw = App.page.findDepartures({ date, adults: 2, children: 0, under4s: 0 });
    const fitting = raw.departures.filter((d: { problem: unknown; price: unknown }) => !d.problem && d.price != null);
    fitting.sort((a: { price: { total: string } }, b: { price: { total: string } }) =>
      Number(a.price.total.replace(/[^\d.]/g, "")) - Number(b.price.total.replace(/[^\d.]/g, "")));
    return { value, expected: fitting[0]?.tourId };
  }, { program, date });
  expect(result.expected).toBeTruthy();
  expect(result.value).toBe(result.expected);
});

test("Tours irreversible actions require native review with valid arguments", async ({ page }) => {
  await page.goto(tours + "/");
  const results = await page.evaluate(async () => {
    const siteUrl = "/site.js";
    const { AssistantMount } = await import(siteUrl);
    const engine = AssistantMount.engine;
    const args = [
      { firstName: "Test", lastName: "Visitor", email: "test@example.com", phone: "+15555550100", expectedVersion: 0 },
      { code: "HT-3MVK", lastName: "Visitor" },
    ];
    const results = [];
    for (const [i, name] of ["reserve_basket", "cancel_reservation"].entries()) {
      const ref = location.origin + "/marrow_point_harbor_tours#" + name;
      const plan = engine.actions.prepare({ kind: "action", action: ref, arguments: args[i] });
      let asked = false;
      const receipt = await engine.actions.execute(plan, async (items: unknown[]) => {
        asked = true;
        return false;
      }, crypto.randomUUID());
      results.push({ name, effect: plan[0].entry.effect, asked, cancelled: receipt === null });
    }
    return results;
  });
  expect(results).toEqual(["reserve_basket", "cancel_reservation"].map(name => ({
    name, effect: "irreversible", asked: true, cancelled: true,
  })));
});

test("Tours opens its own review for a valid reservation and cancellation", async ({ page }) => {
  await page.goto(tours + "/");
  const pending = page.evaluate(async () => {
    const siteUrl = "/site.js", appUrl = "/js/app.js";
    const { AssistantMount } = await import(siteUrl);
    const { App } = await import(appUrl);
    const tourDataUrl = "/js/tour-data.js";
    const { TourData } = await import(tourDataUrl);
    const engine = AssistantMount.engine;
    const tour = TourData.findById(TourData.TOURS, "seal-rocks");
    let added;
    for (let offset = 1; offset <= TourData.BOOK_AHEAD_DAYS && !added?.ok; offset++) {
      const date = new Date(Date.now() + 86400000 * offset).toISOString().slice(0, 10);
      const departure = App.page.findDepartures({ date, adults: 2, children: 0, under4s: 0 })
        .departures?.find((d: any) => d.tourId === "seal-rocks" && d.time === "10:00" && !d.problem);
      if (departure) added = App.page.addTrip({ tourId: departure.tourId, date, time: departure.time, adults: 2, children: 0, under4s: 0 });
    }
    if (!added?.ok) throw new Error("Could not prepare an available local test departure");
    const before = JSON.stringify(App.page.getState().basket);
    const actions = [
      ["reserve_basket", { firstName: "Test", lastName: "Visitor", email: "test@example.com",
        phone: "+15555550100", expectedVersion: App.page.version }],
      ["cancel_reservation", { code: "HT-3MVK", lastName: "Thorne" }],
    ];
    const cancelled = [];
    for (const [name, args] of actions) {
      const plan = engine.actions.prepare({ kind: "action", action: location.origin + "/marrow_point_harbor_tours#" + name, arguments: args });
      const result = await engine.actions.execute(plan, (items: unknown[]) => engine.askVisitor(() => engine.onActionConfirm(items)), crypto.randomUUID());
      cancelled.push(result === null);
    }
    return { cancelled, unchanged: before === JSON.stringify(App.page.getState().basket),
      reservation: App.page.lookUpReservation("HT-3MVK", "Thorne").ok };
  });
  await page.getByRole("button", { name: "Don't reserve" }).click();
  await page.getByRole("button", { name: "Keep the reservation" }).click();
  expect(await pending).toEqual({ cancelled: [true, true], unchanged: true, reservation: true });
});
