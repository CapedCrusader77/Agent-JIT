import { AlertCircle, CheckCircle2 } from "lucide-react";
import { diagnose } from "./benchmark-sessions";
import { fmt, type Entry } from "./model";

export function CheckResult({ row }: { row: Entry }) {
  const { expected, observed, issue, hint, last } = diagnose(row);
  return (
    <section className={"check-result" + (issue ? " failed" : "")}>
      <h3 className="row">
        {issue ? <AlertCircle /> : <CheckCircle2 />}
        {issue ?? (row.correct ? "Check passed" : "Unchecked")}
      </h3>
      <dl>
        <div>
          <dt>Expected</dt>
          <dd>{expected}</dd>
        </div>
        <div>
          <dt>Observed</dt>
          <dd>{observed}</dd>
        </div>
      </dl>
      {issue && (
        <>
          <p>{hint}</p>
          {last && (
            <small>
              Last workflow step ·{" "}
              <code>
                {last.step} / {last.op} · {last.phase} · {fmt(last.atMs)} ms
              </code>
            </small>
          )}
        </>
      )}
    </section>
  );
}
