await import("./build.mjs");
await import("./serve.mjs");
process.send?.("ready");
process.disconnect?.();
