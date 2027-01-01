import { expect, test } from "@playwright/test";
import { tours } from "../packages/trace-recorder/schema";

// P4 flags "remove" by name. Exercise the actual published action, then
// restore the same departure. A restored basket must still invalidate old reviews.
test("Harbor basket removal is reversible and invalidates stale reservations", async ({ page }) => {
  const unexpected: string[] = [];
  await page.route("**/*", route => {
    const req = route.request();
    if (new URL(req.url()).origin === tours && req.method() === "GET") return route.continue();
    unexpected.push(req.method());
    return route.abort();
  });
  await page.goto(tours + "/");
  const pending = page.evaluate(async () => {
    const url = "/js/app.js", mount = "/site.js";
    const { App } = await import(url);
    const { AssistantMount } = await import(mount);
    const site = App.page, engine = AssistantMount.engine;
    const date = new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10);
    const party = { date, adults: 2, children: 0, under4s: 0 };
    const departure = site.findDepartures(party).departures.find((d: {price: unknown}) => d.price);
    const trip = { ...party, tourId: departure.tourId, time: departure.time };
    const first = site.addTrip(trip);
    const proposal = { firstName: "Demo", lastName: "Visitor", email: "demo@example.com",
      phone: "+12025550123", expectedVersion: first.basket.version };
    if (!site.checkReservation(proposal).ok) throw Error("Expected a valid demo proposal");
    const action = location.origin + "/marrow_point_harbor_tours#remove_trip_from_basket";
    const plan = engine.actions.prepare({ kind: "action", action,
      arguments: { date, tourId: trip.tourId, time: trip.time } });
    const receipts = await engine.actions.execute(plan, engine.onActionConfirm, crypto.randomUUID());
    const removed = site.getState().basket;
    const restored = site.addTrip(trip);
    return { effect: plan[0].entry.effect, status: receipts[0].status,
      before: first.basket.trips, after: restored.basket.trips, removed: removed.trips,
      staleAccepted: site.checkReservation(proposal).ok,
      freshAccepted: site.checkReservation({ ...proposal, expectedVersion: restored.basket.version }).ok };
  });
  const review = page.getByRole("dialog");
  await expect(review).toContainText("remove_trip_from_basket");
  await expect(review).toContainText(tours);
  await review.getByRole("button", { name: "Confirm actions" }).click();
  const result = await pending;
  expect(result.before).toHaveLength(1);
  expect(result).toMatchObject({ effect: "write", status: "succeeded", removed: [],
    after: result.before, staleAccepted: false, freshAccepted: true });
  expect(unexpected).toEqual([]);
});
