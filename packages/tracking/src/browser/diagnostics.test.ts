/**
 * Browser SDK diagnostics tests (M7).
 *
 * `deriveSdkHealth` is pure, so every precedence rule is asserted directly rather than through a
 * running client — the same reason `runtime/telemetry.ts`'s equivalent is tested this way.
 */

import { describe, expect, it } from "vitest";

import { deriveSdkHealth, type SdkCounters } from "../index";

const counters = (over: Partial<SdkCounters> = {}): SdkCounters => ({
  queueSize: 0,
  consecutiveFailures: 0,
  droppedEvents: 0,
  retryCount: 0,
  lastFlushAt: null,
  ...over,
});

describe("Browser SDK diagnostics: deriveSdkHealth", () => {
  it("reports healthy with clean counters", () => {
    expect(deriveSdkHealth(counters(), 100)).toEqual({ status: "healthy", detail: "delivering normally" });
  });

  it("reports unavailable at 3 consecutive failures", () => {
    expect(deriveSdkHealth(counters({ consecutiveFailures: 3 }), 100).status).toBe("unavailable");
  });

  it("does not report unavailable at 2 consecutive failures", () => {
    // Below the threshold — a couple of hiccups is not "the client cannot reach the Collector".
    expect(deriveSdkHealth(counters({ consecutiveFailures: 2 }), 100).status).not.toBe("unavailable");
  });

  it("reports degraded once the queue crosses 80% of its cap", () => {
    expect(deriveSdkHealth(counters({ queueSize: 80 }), 100).status).toBe("degraded");
    expect(deriveSdkHealth(counters({ queueSize: 79 }), 100).status).toBe("healthy");
  });

  it("reports degraded, not healthy, when events were dropped even with an empty queue", () => {
    expect(deriveSdkHealth(counters({ droppedEvents: 1 }), 100)).toEqual({
      status: "degraded",
      detail: "1 event(s) dropped this session",
    });
  });

  it("outranks a full queue and drops with consecutive failures — the more urgent signal wins", () => {
    // A client actively unable to reach the Collector is a different, more urgent problem than one
    // that is merely busy or has dropped a malformed batch — collapsing them would bury it.
    const status = deriveSdkHealth(counters({ consecutiveFailures: 5, queueSize: 99, droppedEvents: 10 }), 100).status;
    expect(status).toBe("unavailable");
  });

  it("outranks a nonzero drop count with a full queue", () => {
    const status = deriveSdkHealth(counters({ queueSize: 90, droppedEvents: 1 }), 100).status;
    expect(status).toBe("degraded");
  });
});
