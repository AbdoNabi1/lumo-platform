/**
 * ExecutionTrace tests (P5.5, constraints 7, 8).
 *
 * The properties asserted here are the ones the Explanation API is built on top of, so a regression
 * in any of them turns every explanation into a plausible-looking guess:
 *
 * 1. **Reasons are structured.** A consumer must never need to parse `message` to learn a cause.
 * 2. **Status cannot contradict content.** A node recording an error cannot close `ok`, and a parent
 *    cannot be green over red children.
 * 3. **`skipped` and `not_reached` are distinct.** A decision with a reason is not the same fact as
 *    an absence of information.
 * 4. **The trace is deeply frozen**, for the same reason the plan is: `readonly` is erased at
 *    runtime, and a mutable forensic record is not a forensic record.
 */

import { describe, expect, it } from "vitest";

import {
  ancestryOf,
  fingerprintTrace,
  nodeAt,
  nodesOfKind,
  notesWithCode,
  walkTrace,
  type ExecutionPlan,
  type TraceClock,
} from "../index";
// `startTrace` is intentionally not part of the package's public surface — see the note in
// `execution/index.ts`. This test constructs traces directly, which is legitimate for a test of the
// builder itself, so it imports the internal module directly rather than through the barrel.
import { startTrace } from "./trace-builder";

/** A plan stub — the trace only reads its identity fields, so nothing else needs to be real. */
const planStub = {
  planId: "plan-1",
  eventName: "purchase",
  fingerprint: "fp-abc",
} as unknown as ExecutionPlan;

/** Advances 10ms per read, so durations are deterministic but not degenerate. */
function tickingClock(stepMs = 10): TraceClock {
  let current = Date.parse("2026-07-20T12:00:00.000Z");
  return {
    now: () => {
      const at = new Date(current);
      current += stepMs;
      return at;
    },
  };
}

const builder = (clock: TraceClock = tickingClock()) =>
  startTrace({ traceId: "trace-1", eventId: "evt-1", plan: planStub, clock });

describe("ExecutionTrace: structure", () => {
  it("carries plan identity so the trace is interpretable without the plan", () => {
    const trace = builder().seal();

    // Copied, not referenced. A trace read back months later must still be able to answer "was this
    // processed under the plan we think it was?" when the plan itself is long gone.
    expect(trace.planId).toBe("plan-1");
    expect(trace.planFingerprint).toBe("fp-abc");
    expect(trace.eventName).toBe("purchase");
  });

  it("nests destination sections under their destination, not beside them", () => {
    const b = builder();
    const destinations = b.section("destinations");
    const meta = destinations.child("destination", "meta.capi");
    meta.child("mapping").close();
    meta.close();
    destinations.close();

    const trace = b.seal();

    // The nesting IS the causation. A mapping failure beside its destination rather than under it
    // would leave "whose mapping failed?" to be inferred from ordering.
    expect(nodeAt(trace, "destinations/meta.capi/mapping")).not.toBeNull();
    expect(nodeAt(trace, "destinations/meta.capi")?.children.map((c) => c.kind)).toEqual(["mapping"]);
  });

  it("gives colliding siblings distinct paths", () => {
    const b = builder();
    const delivery = b.section("delivery");
    delivery.child("retry", "attempt").close();
    delivery.child("retry", "attempt").close();
    delivery.close();

    const paths = [...walkTrace(b.seal().root)].map((n) => n.path);

    // Two nodes sharing a path would make `nodeAt` return whichever came first, and an explanation
    // would then point at the wrong attempt while looking entirely correct.
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths).toContain("delivery/attempt");
    expect(paths).toContain("delivery/attempt#2");
  });

  it("keeps incrementing the suffix past the second collision", () => {
    const b = builder();
    const delivery = b.section("delivery");
    delivery.child("retry", "attempt").close();
    delivery.child("retry", "attempt").close();
    delivery.child("retry", "attempt").close();
    delivery.close();

    // A suffix scheme that only checked "is #2 taken?" would silently reuse `#2` for the third
    // collision instead of advancing to `#3` — the loop in `#uniquePath` must actually loop.
    const paths = [...walkTrace(b.seal().root)].map((n) => n.path);
    expect(paths).toEqual(
      expect.arrayContaining(["delivery/attempt", "delivery/attempt#2", "delivery/attempt#3"]),
    );
    expect(new Set(paths).size).toBe(paths.length);
  });

  it("returns the full ancestry of a node, root first", () => {
    const b = builder();
    const destinations = b.section("destinations");
    destinations.child("destination", "meta.capi").child("payload").close();
    destinations.close();

    const chain = ancestryOf(b.seal(), "destinations/meta.capi/payload");

    // An answer that returns a bare node is not actionable: "the payload failed" needs "under which
    // destination?" to be usable.
    expect(chain.map((n) => n.kind)).toEqual(["execution", "destinations", "destination", "payload"]);
  });
});

describe("ExecutionTrace: status cannot contradict content", () => {
  it("closes a node that recorded an error as failed, even without being told", () => {
    const b = builder();
    const validation = b.section("validation");
    validation.error({ code: "validation_rule_failed", message: "currency missing" });
    validation.close();

    expect(nodeAt(b.seal(), "validation")?.status).toBe("failed");
  });

  it("closes a node that recorded only a warning as warning", () => {
    const b = builder();
    const validation = b.section("validation");
    validation.warn({ code: "validation_rule_warned", message: "deprecated parameter" });
    validation.close();

    expect(nodeAt(b.seal(), "validation")?.status).toBe("warning");
  });

  it("propagates a child failure to its parent", () => {
    const b = builder();
    const destinations = b.section("destinations");
    const meta = destinations.child("destination", "meta.capi");
    meta.error({ code: "delivery_retries_exhausted", message: "5 attempts failed" });
    meta.close();
    destinations.close();

    const trace = b.seal();

    // A green parent over red children is the exact shape that hides a failure in a UI that
    // collapses by default.
    expect(nodeAt(trace, "destinations")?.status).toBe("failed");
    expect(trace.status).toBe("failed");
  });

  it("outranks a sibling warning with a sibling failure — error wins the rollup", () => {
    const b = builder();
    const destinations = b.section("destinations");
    destinations.child("destination", "tiktok.events").warn({
      code: "parameter_excluded_by_capability",
      message: "content_ids excluded",
    });
    const meta = destinations.child("destination", "meta.capi");
    meta.error({ code: "delivery_retries_exhausted", message: "5 attempts failed" });
    meta.close();
    destinations.close();

    // `deriveStatus` checks children for `failed` before it checks for `warning`. That ordering is
    // exactly what this test pins down: swap the two checks and a real delivery failure sitting next
    // to a harmless warning would report as merely "warning" instead of "failed".
    expect(nodeAt(b.seal(), "destinations")?.status).toBe("failed");
  });

  it("does not let a skipped child fail its parent", () => {
    const b = builder();
    const parameters = b.section("parameters");
    parameters
      .child("transformations", "pii_hashing")
      .skip({ code: "stage_disabled_by_plan", message: "no parameter declares a hashing policy" });
    parameters.close();

    const trace = b.seal();

    // An optimized plan that disabled a stage has not made the execution worse. Rolling `skipped`
    // up as a failure would make every optimization look like a defect.
    expect(nodeAt(trace, "parameters")?.status).toBe("ok");
    expect(trace.status).toBe("ok");
  });

  it("ignores a second close rather than overwriting the first", () => {
    const b = builder();
    const routing = b.section("routing");
    routing.error({ code: "delivery_not_attempted", message: "no destination matched" });
    routing.close();
    routing.close("ok");

    // A later `close("ok")` unwinding through a `finally` must not erase a recorded failure.
    expect(nodeAt(b.seal(), "routing")?.status).toBe("failed");
  });

  it("closes still-open nodes at seal instead of throwing", () => {
    const b = builder();
    const destinations = b.section("destinations");
    destinations.child("destination", "meta.capi").child("delivery");

    // Execution aborting mid-stage is exactly when the trace matters most. A builder that threw
    // while unwinding a real failure would replace the diagnostic with its own.
    const trace = b.seal();
    expect(nodeAt(trace, "destinations/meta.capi/delivery")?.status).toBe("ok");
    expect(trace.end).toBeDefined();
  });
});

describe("ExecutionTrace: skipped vs not_reached", () => {
  it("distinguishes a plan decision from an absence of information", () => {
    const b = builder();
    b.section("transformations").skip({
      code: "stage_disabled_by_plan",
      message: "no parameter declares a hashing policy",
    });
    b.section("delivery").notReached({
      code: "stage_not_reached",
      message: "validation aborted the execution",
    });

    const trace = b.seal();

    // Collapsing these into one status makes "why was hashing not executed?" answerable in one case
    // and quietly wrong in the other: one is a decision, the other is missing data.
    expect(nodeAt(trace, "transformations")?.status).toBe("skipped");
    expect(nodeAt(trace, "delivery")?.status).toBe("not_reached");
  });
});

describe("ExecutionTrace: reasons are structured, never parsed", () => {
  it("records a machine-readable code and typed detail alongside the human message", () => {
    const b = builder();
    b.section("routing").reason({
      code: "destination_consent_denied",
      message: "meta.capi requires marketing consent, which was denied",
      detail: { destination: "meta.capi", purpose: "marketing" },
    });

    const found = notesWithCode(b.seal(), ["destination_consent_denied"]);

    // The whole point: a consumer counting consent exclusions reads `detail.purpose`, never a regex
    // over the message. Improving the wording must not break the consumer.
    expect(found[0]?.notes[0]?.detail).toEqual({ destination: "meta.capi", purpose: "marketing" });
  });

  it("keeps one reason per node while accumulating warnings and errors", () => {
    const b = builder();
    const node = b.section("validation");
    node.reason({ code: "validation_rule_failed", message: "first" });
    node.reason({ code: "validation_rule_errored", message: "second" });
    node.warn({ code: "validation_rule_warned", message: "w1" });
    node.warn({ code: "validation_rule_warned", message: "w2" });
    node.close();

    const sealed = nodeAt(b.seal(), "validation");

    // A list of reasons would leave every consumer to pick *the* cause, and they would not all pick
    // the same one. Extra facts are warnings/errors; the reason is singular.
    expect(sealed?.reason?.code).toBe("validation_rule_errored");
    expect(sealed?.warnings).toHaveLength(2);
  });

  it("finds every node of a kind in traversal order", () => {
    const b = builder();
    const destinations = b.section("destinations");
    destinations.child("destination", "meta.capi").close();
    destinations.child("destination", "tiktok.events").close();
    destinations.close();

    expect(nodesOfKind(b.seal(), "destination").map((n) => n.label)).toEqual([
      "meta.capi",
      "tiktok.events",
    ]);
  });
});

describe("ExecutionTrace: immutability and determinism", () => {
  it("is deeply frozen, not merely readonly", () => {
    const b = builder();
    b.section("routing").close();
    const trace = b.seal();

    // `readonly` is erased at runtime. Without a real freeze, a stage written in JavaScript could
    // edit the forensic record of its own execution.
    expect(Object.isFrozen(trace)).toBe(true);
    expect(Object.isFrozen(trace.root)).toBe(true);
    expect(Object.isFrozen(trace.root.children)).toBe(true);
    expect(Object.isFrozen(trace.root.children[0])).toBe(true);
  });

  it("fingerprints identically across runs that differ only in timing", () => {
    const build = (clock: TraceClock) => {
      const b = startTrace({ traceId: "t", eventId: "e", plan: planStub, clock });
      b.section("routing").reason({
        code: "destination_selected",
        message: "matched rule r1",
        detail: { destination: "meta.capi" },
      });
      return b.seal();
    };

    const fast = build(tickingClock(1));
    const slow = build(tickingClock(500));

    // Timing is the one part of a deterministic execution that legitimately varies. Including it
    // would make every replay look divergent and the check would be abandoned as noise.
    expect(fingerprintTrace(fast)).toBe(fingerprintTrace(slow));
    expect(fast.durationMs).not.toBe(slow.durationMs);
  });

  it("fingerprints differently when a recorded cause differs", () => {
    const build = (destination: string) => {
      const b = builder(tickingClock(0));
      b.section("routing").reason({
        code: "destination_selected",
        message: "matched",
        detail: { destination },
      });
      return b.seal();
    };

    expect(fingerprintTrace(build("meta.capi"))).not.toBe(fingerprintTrace(build("tiktok.events")));
  });

  it("excludes the human message from the fingerprint", () => {
    const build = (message: string) => {
      const b = builder(tickingClock(0));
      b.section("routing").reason({ code: "destination_selected", message, detail: { d: 1 } });
      return b.seal();
    };

    // Rewording an operator-facing message must not make two identical executions look divergent —
    // the same reason no consumer parses it.
    expect(fingerprintTrace(build("matched rule r1"))).toBe(fingerprintTrace(build("rule r1 matched")));
  });

  it("records a duration on every node", () => {
    const b = builder();
    const destinations = b.section("destinations");
    destinations.child("destination", "meta.capi").close();
    destinations.close();

    for (const node of walkTrace(b.seal().root)) {
      // "Where did the 800ms go?" is answered by comparing a parent's duration to its children's,
      // which requires both to exist.
      expect(node.durationMs).toBeGreaterThanOrEqual(0);
      expect(Date.parse(node.end)).toBeGreaterThanOrEqual(Date.parse(node.start));
    }
  });
});
