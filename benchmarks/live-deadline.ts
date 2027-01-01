// The pinned browser runtime creates a 90-second composition clock per turn.
// Only the isolated evaluation page extends its top-level clock for local CPU inference.
export function configureEvaluationDeadline({ engine, timeoutMs }: { engine: any; timeoutMs: number }) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 90000 || timeoutMs > 1800000 ||
      typeof engine?._makeCtx !== "function") throw new Error("Unsupported evaluation deadline");
  const makeCtx = engine._makeCtx;
  engine._makeCtx = function (args: any) {
    if (args?.isTop && args.composition) {
      const composition = args.composition;
      if (typeof composition.clock?.resume !== "function") throw new Error("Unsupported composition clock");
      composition.deadline = Date.now() + timeoutMs;
      composition.clock.resume();
    }
    return makeCtx.call(this, args);
  };
}
