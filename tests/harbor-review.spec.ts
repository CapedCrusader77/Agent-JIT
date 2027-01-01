import { test, expect } from "@playwright/test";
import { tours } from "../packages/trace-recorder/schema";

test("Harbor native review protects valid reservations and cancellations", async ({ page }) => {
  await page.goto(tours + "/");
  await page.waitForFunction(() => !!(window as any).__nsweb?.engine?.actions);
  const setup = await page.evaluate(async () => {
    const appPath = "/js/app.js";
    const { App } = await import(appPath);
    const engine = (window as any).__nsweb.engine;
    const date = App.page.getState().nextDays[4].date;
    const departures = App.page.findDepartures({ date, adults: 2, children: 0, under4s: 0 }).departures;
    const trip = departures.find((d: any) => !d.problem && d.price);
    if (!trip) throw new Error("No available Harbor departure");
    const added = App.page.addTrip({ tourId: trip.tourId, date, time: trip.time, adults: 2, children: 0, under4s: 0 });
    if (!added.ok) throw new Error("Could not prepare basket");
    const reserve = { firstName: "Test", lastName: "Visitor", email: "test@example.com", phone: "5551234567", expectedVersion: added.basket.version };
    (window as any).__harborReview = { App, engine, reserve };
    return added.basket.version;
  });
  const start = async (name: string, args?: unknown) => page.evaluate(({ name, args }) => {
    const state = (window as any).__harborReview;
    const action = state.engine.actions.entries.get(location.origin + "/marrow_point_harbor_tours#" + name);
    if (!action || action.effect !== "irreversible") throw new Error("Missing irreversible action");
    const plan = state.engine.actions.prepare({ kind: "action", action: action.ref, arguments: args ?? state.reserve });
    state.pending = state.engine.actions.execute(plan,
      (items: unknown[]) => state.engine.askVisitor(() => state.engine.onActionConfirm(items)), crypto.randomUUID());
  }, { name, args });
  const result = () => page.evaluate(() => (window as any).__harborReview.pending);
  const basket = () => page.evaluate(() => (window as any).__harborReview.App.page.getState().basket);
  await start("reserve_basket");
  await expect(page.getByRole("dialog")).toContainText("Reserve these trips?");
  await page.getByRole("button", { name: "Don't reserve" }).click();
  expect(await result()).toBeNull();
  expect((await basket()).version).toBe(setup);
  await start("reserve_basket");
  await page.getByRole("button", { name: "Reserve the trips" }).click();
  const receipt = (await result())[0];
  expect(receipt.result.ok).toBe(true);
  const code = receipt.result.reservation.code;
  await start("cancel_reservation", { code, lastName: "Visitor" });
  await expect(page.getByRole("dialog")).toContainText("Cancel this reservation?");
  await page.getByRole("button", { name: "Keep the reservation" }).click();
  expect(await result()).toBeNull();
  expect(await page.evaluate(code => (window as any).__harborReview.App.page.lookUpReservation(code, "Visitor").ok, code)).toBe(true);
  await start("cancel_reservation", { code, lastName: "Visitor" });
  await page.getByRole("button", { name: "Cancel the reservation" }).click();
  expect((await result())[0].result.ok).toBe(true);
});
