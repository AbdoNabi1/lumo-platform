/**
 * Explanation API tests (P5.5, constraint 8).
 *
 * The load-bearing property is not "the engine returns an answer" — it is **where the answer came
 * from**. An explanation that is composed after the fact is confident, plausible and describes a
 * different execution than the one being debugged, and an operator cannot tell the two apart. So the
 * central test asserts the returned note is the *same object* the executor recorded, and the rest
 * assert that a question with no recorded cause says so instead of guessing.
 */

import { describe, expect, it } from "vitest";

import {
  QUESTION_CODES,
  ask,
  traceMatchesPlan,
  unselectedDestinations,
  type ExecutionPlan,
  type ExecutionTrace,
  type ExplanationQuestion,
  type TraceClock,
  type TraceReasonCode,
} from "../index";
// `startTrace` is intentionally not public — see the note in `execution/index.ts`.
import { startTrace } from "./trace-builder";

const planStub = {
  planId: "plan-1",
  eventName: "purchase",
  fingerprint: "fp-abc",
} as unknown as ExecutionPlan;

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

/**
 * A trace resembling one real execution: Meta delivered, TikTok excluded by consent, Pinterest by an
 * unmatched rule, hashing skipped by the plan, one parameter dropped by a capability.
 */
function scenario(): ExecutionTrace {
  const b = startTrace({ traceId: "t1", eventId: "e1", plan: planStub, clock: clock() });

  const parameters = b.section("parameters");
  parameters.warn({
    code: "parameter_excluded_by_capability",
    message: "meta.capi does not accept array data (contents)",
    detail: { parameterId: "param.contents", destination: "meta.capi", capability: "supportsArrays" },
  });
  parameters.close();

  b.section("transformations", "pii_hashing").skip({
    code: "stage_disabled_by_plan",
    message: "no parameter declares a hashing policy",
    detail: { stage: "pii_hashing" },
  });

  const routing = b.section("routing");
  routing.warn({
    code: "destination_consent_denied",
    message: "tiktok.events requires marketing consent, which was denied",
    detail: { destination: "tiktok.events", purpose: "marketing" },
  });
  routing.warn({
    code: "destination_rule_not_matched",
    message: "no rule in default routed to pinterest.capi",
    detail: { destination: "pinterest.capi", ruleId: "r-default" },
  });
  routing.close();

  const destinations = b.section("destinations");
  const meta = destinations.child("destination", "meta.capi");
  const mapping = meta.child("mapping");
  mapping.reason({
    code: "mapping_selected",
    message: "meta.capi.mapping v3 selected",
    detail: { destination: "meta.capi", mappingKey: "meta.capi.mapping" },
  });
  mapping.close();

  const payload = meta.child("payload");
  payload.warn({
    code: "mapping_fallback_applied",
    message: "currency absent; default USD emitted",
    detail: { target: "custom_data.currency" },
  });
  payload.warn({
    code: "transform_applied",
    message: "minor_to_major applied to value",
    detail: { transform: "minor_to_major", target: "custom_data.value" },
  });
  payload.close();
  meta.close();
  destinations.close();

  return b.seal();
}

describe("Explanation API: answers are retrieved, never composed", () => {
  it("returns the exact note object the executor recorded", () => {
    const trace = scenario();
    const answer = ask(trace, { kind: "parameter_removed", parameterId: "param.contents" });

    expect(answer.answered).toBe(true);
    if (!answer.answered) return;

    const recorded = trace.root.children
      .find((n) => n.kind === "parameters")
      ?.warnings.find((w) => w.code === "parameter_excluded_by_capability");

    // Reference equality is the assertion. A composed or re-rendered explanation would be a
    // different object describing a decision it did not witness.
    expect(answer.findings[0]?.note).toBe(recorded);
  });

  it("says 'not recorded' rather than inventing a cause", () => {
    const answer = ask(scenario(), { kind: "replay_blocked" });

    expect(answer.answered).toBe(false);
    if (answer.answered) return;

    // Falsifiable: an operator can see the engine asked the right question and the executor never
    // answered it. The fix is for the executor to record it, not for this module to infer it.
    expect(answer.code).toBe("not_recorded");
    expect(answer.searched).toEqual(["replay_not_supported", "replay_refused"]);
  });

  it("locates every finding by path and full ancestry", () => {
    const answer = ask(scenario(), { kind: "fallback_applied", destination: "meta.capi" });
    expect(answer.answered).toBe(true);
    if (!answer.answered) return;

    // "required value missing" is noise; "under destinations/meta.capi/payload" is a fix.
    expect(answer.findings[0]?.path).toBe("destinations/meta.capi/payload");
    expect(answer.findings[0]?.ancestry).toEqual([
      "",
      "destinations",
      "destinations/meta.capi",
      "destinations/meta.capi/payload",
    ]);
  });
});

describe("Explanation API: the questions an operator actually asks", () => {
  const cases: readonly { readonly name: string; readonly q: ExplanationQuestion; readonly code: TraceReasonCode }[] = [
    {
      name: "why was parameter X removed?",
      q: { kind: "parameter_removed", parameterId: "param.contents" },
      code: "parameter_excluded_by_capability",
    },
    {
      name: "why wasn't TikTok selected?",
      q: { kind: "destination_not_selected", destination: "tiktok.events" },
      code: "destination_consent_denied",
    },
    {
      name: "why wasn't Pinterest selected?",
      q: { kind: "destination_not_selected", destination: "pinterest.capi" },
      code: "destination_rule_not_matched",
    },
    {
      name: "why was mapping A used?",
      q: { kind: "mapping_used", destination: "meta.capi" },
      code: "mapping_selected",
    },
    {
      name: "why wasn't hashing executed?",
      q: { kind: "stage_not_executed", stage: "pii_hashing" },
      code: "stage_disabled_by_plan",
    },
    {
      name: "why was the payload transformed?",
      q: { kind: "payload_transformed", destination: "meta.capi" },
      code: "transform_applied",
    },
    {
      name: "why did a fallback occur?",
      q: { kind: "fallback_applied" },
      code: "mapping_fallback_applied",
    },
  ];

  for (const { name, q, code } of cases) {
    it(name, () => {
      const answer = ask(scenario(), q);
      expect(answer.answered).toBe(true);
      if (!answer.answered) return;
      expect(answer.findings.map((f) => f.note.code)).toContain(code);
    });
  }

  it("does not attribute one destination's cause to another", () => {
    const answer = ask(scenario(), { kind: "destination_not_selected", destination: "meta.capi" });

    // Meta WAS selected. Returning TikTok's consent denial here — because both notes live under
    // `routing` — is the exact wrong answer a substring match over `message` would produce.
    expect(answer.answered).toBe(false);
  });

  it("scopes by tree position even when the note omits the destination key", () => {
    const answer = ask(scenario(), { kind: "payload_transformed", destination: "meta.capi" });
    expect(answer.answered).toBe(true);
    if (!answer.answered) return;

    // The `transform_applied` note carries no `destination` detail; it is Meta's because of where it
    // sits. Nesting is the more reliable of the two signals.
    expect(answer.findings.some((f) => f.note.code === "transform_applied")).toBe(true);
  });
});

describe("Explanation API: bulk and integrity", () => {
  it("lists every unselected destination without being told which to ask about", () => {
    const unselected = unselectedDestinations(scenario());

    // An operator staring at a missing conversion does not know which destinations to ask about —
    // which is precisely what the per-destination question requires them to already know.
    expect(unselected.map((u) => u.destination)).toEqual(["pinterest.capi", "tiktok.events"]);
    expect(unselected[1]?.findings[0]?.note.detail).toEqual({
      destination: "tiktok.events",
      purpose: "marketing",
    });
  });

  it("returns an empty list, not a defect, when nothing was unselected", () => {
    const b = startTrace({ traceId: "t2", eventId: "e2", plan: planStub, clock: clock() });
    const routing = b.section("routing");
    routing.child("routing", "meta.capi").reason({
      code: "destination_selected",
      message: "meta.capi matched the rule set",
      detail: { destination: "meta.capi" },
    });
    routing.close();

    // A trace where every planned destination was selected must report "nothing to explain", not an
    // empty finding wearing the shape of a real one — the bulk query has to agree with `ask()` that
    // "not recorded" and "recorded as empty" are different facts.
    expect(unselectedDestinations(b.seal())).toEqual([]);
  });

  it("detects a trace paired with the wrong plan", () => {
    const trace = scenario();

    expect(traceMatchesPlan(trace, planStub)).toBe(true);
    // An answer read out of a trace produced by a different plan is wrong in the most convincing
    // possible way: every node in it is internally consistent.
    expect(
      traceMatchesPlan(trace, { ...planStub, fingerprint: "fp-other" } as ExecutionPlan),
    ).toBe(false);
  });

  it("leaves no reason code unaskable", () => {
    const askable = new Set(Object.values(QUESTION_CODES).flat());

    // Codes that are outcomes rather than causes — nothing is explained by asking "why did it
    // succeed?", and the result/plan codes are reported by the trace itself.
    const outcomes: readonly TraceReasonCode[] = [
      "delivery_succeeded",
      "destination_selected",
      "replay_permitted",
      "completed",
      "completed_with_warnings",
      "aborted",
      "plan_fingerprint_mismatch",
      "mapping_field_missing_required",
    ];

    const all: readonly TraceReasonCode[] = [
      "stage_disabled_by_plan",
      "stage_not_reached",
      "plan_fingerprint_mismatch",
      "validation_rule_failed",
      "validation_rule_warned",
      "validation_rule_errored",
      "parameter_absent_from_event",
      "parameter_excluded_by_capability",
      "parameter_removed_by_transform",
      "transform_applied",
      "transform_unknown",
      "transform_skipped_by_condition",
      "capability_unsupported",
      "destination_selected",
      "destination_rule_not_matched",
      "destination_consent_denied",
      "destination_disabled",
      "destination_not_registered",
      "mapping_selected",
      "mapping_field_missing_required",
      "mapping_field_condition_failed",
      "mapping_fallback_applied",
      "delivery_succeeded",
      "delivery_attempt_failed",
      "delivery_retries_exhausted",
      "delivery_precondition_failed",
      "delivery_not_attempted",
      "replay_not_supported",
      "replay_refused",
      "replay_permitted",
      "completed",
      "completed_with_warnings",
      "aborted",
    ];

    // A cause execution can record but nobody can ever ask about is a dead end: the information is
    // in the trace and unreachable through the only API anyone uses to read it.
    const unreachable = all.filter((code) => !askable.has(code) && !outcomes.includes(code));
    expect(unreachable).toEqual([]);
  });
});
