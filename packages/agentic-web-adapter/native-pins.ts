import pins from "./native-pins.json";
import { canonical } from "../governance";

type Name = keyof typeof pins;
// The native registry has no behavior version. These reviewed pins detect
// changes to the published description and wrapper source. Changes in the
// implementation behind that wrapper still require a host review.
export function verifyNativeImplementation(name: Name, action: { description: string; execute: unknown }) {
  const pin = pins[name];
  if (typeof action.execute !== "function") throw new Error("Missing native handler");
  const descriptor = { description: action.description,
    handler: Function.prototype.toString.call(action.execute).replace(/\s+/g, "") };
  if (canonical(descriptor) !== canonical(pin))
    throw new Error("Native implementation changed: " + name + ". Review the tool contract before running again.");
}
