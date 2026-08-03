/**
 * Pipeline Executor tests (P5.5, constraints 4, 7, 9, 10).
 *
 * The executor's value is not that it delivers — the delivery pipeline already did that. It is that
 * **the plan is the only configuration it can see**, and that everything it decides ends up in the
 * trace as a structured fact. So these tests assert:
 *
 * 1. Execution is deterministic: two runs over one plan fingerprint identically.
 * 2. Every branch is recorded, including the ones that did nothing.
 * 3. A destination's failure is contained and cannot silence the rest of the fan-out.
 * 4. The summary is derived from the trace, so the two can never disagree.
 */

import { describe, expect, it } from "vitest";

import {
  ask,
  execute,
  fingerprintPlan,
  fingerprintTrace,
  freezePlan,
  nodeAt,
  nodesOfKind,
  plan,
  type DestinationCapabilities,
  type EnrichedEnvelope,
  type EventDefinition,
  type ExecutionContext,
  type ExecutionPlan,
  type ExecutionTransportPort,
  type MappingProfile,
  type ParameterDefinition,
  type PlannedDestination,
  type PlanningDeps,
  type TraceClock,
} from "../index";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const currency: ParameterDefinition = {
  id: "param.currency",
  name: "currency",
  type: "string",
  hashingPolicy: "never",
  piiClassification: "none",
  allowedDestinations: "all",
  description: "ISO-4217 code.",
  schemaVersion: 1,
};

const caps = (destination: string): DestinationCapabilities => ({
  destination,
  supportsHashing: true,
  expectsHashedUserData: true,
  supportsArrays: true,
  supportsCustomParameters: true,
  supportsOfflineEvents: true,
  supportsUserData: true,
  supportsItemData: true,
  supportsRetry: true,
  supportsDeduplication: true,
  supportsConsent: true,
  supportsBatch: true,
  supportsReplay: true,
  supportedTransformations: "all",
  acceptedPiiClasses: ["none", "identifier", "pii"],
});

const mapping = (destination: string): MappingProfile => ({
  key: `${destination}.mapping`,
  version: 1,
  destination,
  fields: [
    { target: "custom_data.currency", source: "payload.currency" },
    // Falls back: the fixture envelope carries no order id.
    { target: "custom_data.order_id", source: "payload.orderId", defaultValue: "unknown" },
    { target: "custom_data.value", source: "payload.valueMinor", transform: "minor_to_major" },
  ],
});

const purchase: EventDefinition = {
  name: "purchase",
  version: 4,
  description: "A completed order.",
  category: "commerce",
  trigger: { kind: "user_action", description: "Confirmation page." },
  requiredParameters: ["param.currency"],
  optionalParameters: [],
  validationRules: [
    {
      id: "rule.currency_present",
      expression: { kind: "exists", path: "payload.currency" },
      message: "currency is required on a purchase",
      severity: "error",
    },
  ],
  transformationRules: [{ parameterId: "param.currency", transform: "uppercase" }],
  consentRequirements: ["marketing"],
  routingRuleSetKey: "default",
  replaySupported: true,
  retention: { retainDays: 400, replayWindowDays: 90 },
  schemaVersion: 2,
  deprecationState: "active",
};

/** Routes to Meta only — Pinterest is planned but never matched, which is the point. */
const ruleSet = {
  id: "default",
  version: 1,
  mode: "all_matches",
  rules: [
    {
      id: "r.meta",
      priority: 1,
      when: { kind: "compare", op: "eq", left: { kind: "ref", path: "event.name" }, right: { kind: "literal", value: "purchase" } },
      then: "meta.capi",
    },
  ],
} as unknown as PlanningDeps["ruleSets"] extends { resolve(k: string): infer R | null } ? R : never;

function deps(destinations: readonly string[] = ["meta.capi", "pinterest.capi"]): PlanningDeps {
  const capabilityList = destinations.map(caps);
  return {
    parameters: {
      resolve: (id) => (id === currency.id ? currency : null),
      resolveVersion: () => null,
      list: () => [currency],
    },
    capabilities: {
      resolve: (d) => capabilityList.find((c) => c.destination === d) ?? null,
      list: () => capabilityList,
    },
    ruleSets: { resolve: () => ruleSet },
    mappings: { resolve: (key) => mapping(key.replace(".mapping", "")) },
    ids: { generate: () => "plan-1" },
    clock: { now: () => new Date("2026-07-20T12:00:00.000Z") },
  };
}

function builtPlan(over: readonly string[] = ["meta.capi", "pinterest.capi"]): ExecutionPlan {
  const result = plan(purchase, deps(over));
  if (result.status !== "planned") {
    throw new Error(`expected a plan, got ${JSON.stringify(result.defects)}`);
  }
  return result.plan;
}

const envelope = (over: Partial<EnrichedEnvelope> = {}): EnrichedEnvelope =>
  ({
    eventId: "evt-1",
    eventName: "purchase",
    eventVersion: 4,
    dedupId: "dedup-1",
    timestamp: "2026-07-20T12:00:00.000Z",
    eventTimestampMs: Date.parse("2026-07-20T12:00:00.000Z"),
    receivedAt: "2026-07-20T12:00:00.050Z",
    environment: "production",
    source: "server",
    consent: { marketing: true, analytics: true, personalization: true },
    context: {},
    properties: {},
    payload: { currency: "USD", valueMinor: 12_500 },
    tenancy: { tenantId: "tenant-1" },
    ...over,
  }) as unknown as EnrichedEnvelope;

const clock = (): TraceClock => {
  let current = Date.parse("2026-07-20T12:00:00.000Z");
  return {
    now: () => {
      const at = new Date(current);
      current += 1;
      return at;
    },
  };
};

const okTransport = (): ExecutionTransportPort => ({
  send: () => Promise.resolve({ ok: true, statusCode: 200, retryable: false, latencyMs: 12 }),
});

function context(over: Partial<ExecutionContext> = {}): ExecutionContext {
  return {
    envelope: envelope(),
    traceId: "trace-1",
    clock: clock(),
    transport: okTransport(),
    jitter: () => 0,
    ...over,
  };
}

// ---------------------------------------------------------------------------

describe("Pipeline Executor: consumes the plan and nothing else", () => {
  it("delivers to the destination the inlined rule set selected", async () => {
    const result = await execute(builtPlan(), context());

    expect(result.delivered).toEqual(["meta.capi"]);
    expect(result.status).toBe("warning"); // fallback + transform warnings, no failure
  });

  it("records the destination the rule set did not select, with the reason", async () => {
    const result = await execute(builtPlan(), context());

    // Pinterest was PLANNED (it is capability-eligible) and not routed. Recording only the delivered
    // set would make "why did this not reach Pinterest?" unanswerable — the most common question.
    expect(result.excluded).toContain("pinterest.capi");

    const answer = ask(result.trace, {
      kind: "destination_not_selected",
      destination: "pinterest.capi",
    });
    expect(answer.answered).toBe(true);
    if (!answer.answered) return;
    expect(answer.findings[0]?.note.code).toBe("destination_rule_not_matched");
  });

  it("writes the full section hierarchy in the frozen order", async () => {
    const result = await execute(builtPlan(), context());

    expect(result.trace.root.children.map((c) => c.kind)).toEqual([
      "planning",
      "resolution",
      "validation",
      "parameters",
      "mapping",
      "transformations",
      "capabilities",
      "routing",
      "destinations",
      "replay",
      "final_result",
    ]);
  });

  it("writes the required destination subtree", async () => {
    const result = await execute(builtPlan(), context());
    const meta = nodeAt(result.trace, "destinations/meta.capi");

    expect(meta?.children.map((c) => c.kind)).toEqual([
      "validation",
      "mapping",
      "payload",
      "delivery",
      "retry",
      "result",
    ]);
  });

  it("is deterministic — two runs fingerprint identically", async () => {
    const p = builtPlan();
    const a = await execute(p, context());
    const b = await execute(p, context());

    // The whole replay-divergence guarantee rests on this. Any hidden clock or random source in the
    // executor would surface here rather than months later as an unexplainable mismatch.
    expect(fingerprintTrace(a.trace)).toBe(fingerprintTrace(b.trace));
  });
});

describe("Pipeline Executor: every branch is recorded", () => {
  it("explains a fallback that actually occurred during mapping", async () => {
    const result = await execute(builtPlan(), context());
    const answer = ask(result.trace, { kind: "fallback_applied", destination: "meta.capi" });

    expect(answer.answered).toBe(true);
    if (!answer.answered) return;
    // `payload.orderId` is absent from the fixture, so the profile default was emitted. Recorded as
    // a fact by `mappingFallbacks`, not inferred by comparing the payload to the default.
    expect(answer.findings[0]?.note.detail).toMatchObject({ target: "custom_data.order_id" });
  });

  it("explains a stage the plan disabled", async () => {
    const result = await execute(builtPlan(), context());
    const answer = ask(result.trace, { kind: "stage_not_executed", stage: "pii_hashing" });

    expect(answer.answered).toBe(true);
    if (!answer.answered) return;
    expect(answer.findings[0]?.note.code).toBe("stage_disabled_by_plan");
    expect(answer.findings[0]?.note.message).toContain("hashing policy");
  });

  it("aborts and marks the run failed when an error-severity rule fails", async () => {
    const result = await execute(
      builtPlan(),
      // No currency: `rule.currency_present` fails at error severity.
      context({ envelope: envelope({ payload: {} } as Partial<EnrichedEnvelope>) }),
    );

    expect(result.status).toBe("failed");
    expect(result.delivered).toEqual([]);

    const answer = ask(result.trace, { kind: "validation_failed" });
    expect(answer.answered).toBe(true);
    if (!answer.answered) return;
    expect(answer.findings[0]?.note.detail).toMatchObject({ ruleId: "rule.currency_present" });

    // Nothing was transmitted, and the trace says so rather than simply omitting the section.
    expect(nodesOfKind(result.trace, "destination")).toHaveLength(0);
  });

  it("refuses to route when the event's consent requirement is not granted", async () => {
    const denied = envelope({
      consent: { marketing: false, analytics: true, personalization: true },
    } as Partial<EnrichedEnvelope>);

    const result = await execute(builtPlan(), context({ envelope: denied }));

    expect(result.delivered).toEqual([]);
    const answer = ask(result.trace, { kind: "destination_not_selected", destination: "meta.capi" });
    expect(answer.answered).toBe(true);
    if (!answer.answered) return;
    expect(answer.findings[0]?.note.code).toBe("destination_consent_denied");
  });

  it("records that replay is permitted, and that this run was not one", async () => {
    const result = await execute(builtPlan(), context());
    const replay = nodeAt(result.trace, "replay");

    // "Allowed but never replayed" and "replayed" are different facts; the plan answers only the
    // first, so the context has to answer the second.
    expect(replay?.reason?.code).toBe("replay_permitted");
    expect(replay?.reason?.detail).toMatchObject({ isReplay: false });
  });
});

describe("Pipeline Executor: failure is contained and recorded", () => {
  it("retries a retryable failure up to the plan's limit, then gives up", async () => {
    let calls = 0;
    const failing: ExecutionTransportPort = {
      send: () => {
        calls += 1;
        return Promise.resolve({ ok: false, retryable: true, statusCode: 503, error: "upstream", latencyMs: 5 });
      },
    };

    const result = await execute(builtPlan(["meta.capi"]), context({ transport: failing }));

    // The plan's retry policy, not a hardcoded number: `supportsRetry` gives Meta 5 attempts.
    expect(calls).toBe(5);
    expect(result.failed).toEqual(["meta.capi"]);

    const answer = ask(result.trace, { kind: "not_delivered", destination: "meta.capi" });
    expect(answer.answered).toBe(true);
    if (!answer.answered) return;
    expect(answer.findings.some((f) => f.note.code === "delivery_retries_exhausted")).toBe(true);
  });

  it("does not retry a permanent failure", async () => {
    let calls = 0;
    const rejecting: ExecutionTransportPort = {
      send: () => {
        calls += 1;
        return Promise.resolve({ ok: false, retryable: false, statusCode: 400, error: "bad request", latencyMs: 3 });
      },
    };

    const result = await execute(builtPlan(["meta.capi"]), context({ transport: rejecting }));

    // Retrying a 400 burns quota to receive the same answer five times.
    expect(calls).toBe(1);
    expect(result.failed).toEqual(["meta.capi"]);
  });

  it("converts a throwing transport into a recorded failure rather than unwinding", async () => {
    const throwing: ExecutionTransportPort = {
      send: () => {
        throw new TypeError("malformed vendor response");
      },
    };

    const result = await execute(builtPlan(["meta.capi"]), context({ transport: throwing }));

    // An adapter raising would otherwise abort the fan-out and leave the trace silent about the
    // destination that caused it.
    expect(result.failed).toEqual(["meta.capi"]);
    const answer = ask(result.trace, { kind: "not_delivered", destination: "meta.capi" });
    expect(answer.answered).toBe(true);
    if (!answer.answered) return;
    expect(answer.findings.some((f) => f.note.message.includes("malformed vendor response"))).toBe(true);

    // The catch branch in `sendOnce` records a `timing` node for the failed attempt — verified
    // directly rather than only inferred from the failure outcome above. The path segment is the
    // NODE'S LABEL ("attempt-1"), not "timing/attempt-1" — `TraceNodeBuilder.child(kind, label)`
    // addresses by label, with `kind` recorded separately as metadata.
    const timing = nodeAt(result.trace, "destinations/meta.capi/attempt-1");
    expect(timing?.kind).toBe("timing");
    expect(timing?.status).toBe("failed");
  });

  it("records a precondition failure rather than throwing when the plan's retry policy is invalid", async () => {
    // `RetryPolicy`'s constructor throws on `maxAttempts < 1`. Nothing in the type system stops a
    // plan from carrying one — `retry.maxAttempts` is a plain `number` — so this proves the executor
    // guards the boundary itself rather than trusting the plan to always be well-formed. The plan
    // must still pass `verifyPlan`, so the fingerprint is recomputed the same way `verifyPlan` itself
    // does: from the body with `fingerprint`/`plannedAt` stripped, never from the stale ones still
    // sitting on `base` after the spread.
    const base = builtPlan(["meta.capi"]);
    const corrupted: PlannedDestination = { ...base.destinations[0]!, retry: { ...base.destinations[0]!.retry, maxAttempts: 0 } };
    const { fingerprint: _staleFingerprint, plannedAt: _staleAt, ...body } = { ...base, destinations: [corrupted] };
    const malformed = freezePlan<ExecutionPlan>({
      ...body,
      fingerprint: fingerprintPlan(body),
      plannedAt: base.plannedAt,
    });

    let calls = 0;
    const transport: ExecutionTransportPort = {
      send: () => {
        calls += 1;
        return Promise.resolve({ ok: true, retryable: false, latencyMs: 1 });
      },
    };

    const result = await execute(malformed, context({ transport }));

    // The transport is never even called — the guard fires before any attempt, which is the point:
    // an invalid retry policy is a plan defect, not a delivery outcome.
    expect(calls).toBe(0);
    expect(result.failed).toEqual(["meta.capi"]);
    // Recorded via `.error()`, which populates `errors[]` — not `.reason`, which is reserved for the
    // single cause a node's STATUS derives from and this isn't the only fact this node could carry.
    const delivery = nodeAt(result.trace, "destinations/meta.capi/delivery");
    expect(delivery?.errors[0]?.code).toBe("delivery_precondition_failed");
  });

  it("keeps the summary derived from the trace, never accumulated beside it", async () => {
    const result = await execute(builtPlan(), context());

    const fromTrace = nodesOfKind(result.trace, "destination")
      .filter((n) => n.status !== "failed")
      .map((n) => n.label)
      .sort();

    // A counter incremented alongside the tree diverges the first time a branch forgets to touch it,
    // and then the summary and the trace disagree with no way to tell which is right.
    expect(result.delivered).toEqual(fromTrace);
  });
});
