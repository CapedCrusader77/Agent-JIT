import { expect, test } from "vitest";
import { verifyNativeImplementation } from "../packages/agentic-web-adapter/native-pins";
import pins from "../packages/agentic-web-adapter/native-pins.json";

test("native descriptor changes fail closed", () => {
  const site = { searchRooms(args: unknown) { return App.page.searchRooms(args); } };
  const action = { description: pins.search_rooms.description, execute: site.searchRooms };
  expect(() => verifyNativeImplementation("search_rooms", action)).not.toThrow();
  expect(() => verifyNativeImplementation("search_rooms", { ...action, description: "changed" })).toThrow();
  expect(() => verifyNativeImplementation("search_rooms", { ...action, execute: () => 1 })).toThrow();
});
declare const App: { page: { searchRooms(args: unknown): unknown } };
