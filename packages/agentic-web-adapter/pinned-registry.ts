import { canonical } from "../governance";
import { verifyNativeImplementation } from "./native-pins";

type NativeName = Parameters<typeof verifyNativeImplementation>[0];
type Registry = { entries: Map<string, unknown> };

function jsonIdentity(value: unknown) {
  return canonical(JSON.parse(JSON.stringify(value)));
}
function freezeData<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freezeData(child);
    Object.freeze(value);
  }
  return value;
}

// Native dispatch resolves the registry entry again and awaits confirmation
// before invoking it. Use the native registry methods with a private immutable
// entry, and recheck the original registry immediately inside the invocation.
export function pinnedActionRegistry<R extends Registry>(RegistryClass: new () => R, registry: Registry,
  ref: string, expectedEntry: unknown, name: NativeName, checkContext: () => void): R {
  function unpack(value: unknown) {
    if (!value || typeof value !== "object") throw new Error("Missing native action");
    const { execute, ...metadata } = value as Record<string, unknown>;
    if (typeof execute !== "function" || typeof metadata.description !== "string")
      throw new Error("Invalid native action");
    return { execute, metadata, description: metadata.description };
  }
  const original = unpack(expectedEntry);
  verifyNativeImplementation(name, original);
  const identity = jsonIdentity(original.metadata);
  const metadata = freezeData(structuredClone(original.metadata));
  const snapshot = Object.freeze({ ...metadata, execute: (...args: unknown[]) => {
    checkContext();
    const currentEntry = registry.entries.get(ref);
    if (currentEntry !== expectedEntry) throw new Error("Native action replaced");
    const current = unpack(currentEntry);
    if (current.execute !== original.execute || jsonIdentity(current.metadata) !== identity)
      throw new Error("Native action changed");
    verifyNativeImplementation(name, current);
    return Reflect.apply(original.execute, snapshot, args);
  } });
  const isolated = new RegistryClass();
  isolated.entries.set(ref, snapshot);
  return isolated;
}
