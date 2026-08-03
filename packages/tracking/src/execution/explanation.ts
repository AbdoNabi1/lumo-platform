/**
 * Explanation API (P5.5, constraint 8) — "why?", answered from the trace and nothing else.
 *
 * ```
 * ExecutionPlan + ExecutionTrace → ask() → Explanation
 * ```
 *
 * ## The one rule this module exists to enforce
 *
 * **An explanation is retrieved, never composed.** Every answer returns the {@link TraceNote} that
 * execution recorded at the moment the decision was taken — the same object, verbatim. This module
 * navigates; it does not narrate.
 *
 * The alternative is worse than it looks. Re-deriving "why was Pinterest not selected?" after the
 * fact means re-evaluating the rule set against *today's* inputs, which are not the inputs that
 * produced the decision. The answer would be confident, plausible, and describing a different
 * execution — the precise failure mode that makes a debugging tool actively harmful, because an
 * operator cannot tell a reconstructed answer from a recorded one.
 *
 * So this file contains no rule evaluation, no capability checks and no registry access. If the
 * trace does not contain the answer, the honest response is {@link UnansweredExplanation} — "not
 * recorded" — and the fix is for the executor to record it, not for this module to infer it.
 *
 * ## Why a closed question type
 *
 * {@link ExplanationQuestion} is a union rather than a free-text string. Each variant maps to the
 * specific {@link TraceReasonCode}s that can answer it, which makes the mapping reviewable in one
 * place and keeps a new reason code from being silently unanswerable by every question.
 *
 * ## Destination scoping follows the tree, not a string
 *
 * A note belongs to a destination when its own `detail.destination` says so **or** when it sits
 * under that destination's node. The nesting is the more reliable of the two — a mapping failure
 * deep under `destinations/meta.capi` is about Meta whether or not whoever wrote that note
 * remembered to repeat the key.
 */

import type { ExecutionPlan } from "./plan";
import {
  TRACE_DETAIL_KEYS,
  ancestryOf,
  detailString,
  notesWithCode,
  type ExecutionTrace,
  type TraceNode,
  type TraceNodeKind,
  type TraceNote,
  type TraceReasonCode,
  type TraceStatus,
} from "./trace";

/** Every question the engine can answer. Extend by adding a variant, never by parsing a string. */
export type ExplanationQuestion =
  /** "Why was parameter X removed?" */
  | { readonly kind: "parameter_removed"; readonly parameterId: string }
  /** "Why wasn't Meta selected?" / "Why wasn't TikTok selected?" */
  | { readonly kind: "destination_not_selected"; readonly destination: string }
  /** "Why was mapping A used?" */
  | { readonly kind: "mapping_used"; readonly destination: string }
  /** "Why did validation fail?" */
  | { readonly kind: "validation_failed"; readonly destination?: string }
  /** "Why was the payload transformed?" */
  | { readonly kind: "payload_transformed"; readonly destination?: string }
  /** "Why wasn't the event delivered?" */
  | { readonly kind: "not_delivered"; readonly destination?: string }
  /** "Why was replay blocked?" */
  | { readonly kind: "replay_blocked" }
  /** "Why wasn't hashing executed?" — and any other stage. */
  | { readonly kind: "stage_not_executed"; readonly stage: string }
  /** "Why did a fallback occur?" */
  | { readonly kind: "fallback_applied"; readonly destination?: string };

/**
 * One recorded cause.
 *
 * `note` is the executor's object, returned as-is. `ancestry` is the path of node addresses from the
 * root down, because a cause without its location is not actionable: *"required value missing"* is
 * noise, *"under `destinations/meta.capi/mapping`, required value missing"* is a fix.
 */
export interface ExplanationFinding {
  readonly path: string;
  readonly kind: TraceNodeKind;
  readonly label: string;
  readonly status: TraceStatus;
  readonly note: TraceNote;
  readonly ancestry: readonly string[];
}

/** A question that resolved to at least one recorded cause. */
export interface AnsweredExplanation {
  readonly answered: true;
  readonly question: ExplanationQuestion;
  readonly findings: readonly ExplanationFinding[];
}

/**
 * No recorded cause.
 *
 * `searched` names the codes that were looked for, so "not recorded" is falsifiable: an operator can
 * see that the engine asked the right question and the executor never answered it. A bare `null`
 * would be indistinguishable from a question this module forgot to implement.
 */
export interface UnansweredExplanation {
  readonly answered: false;
  readonly question: ExplanationQuestion;
  readonly code: "not_recorded";
  readonly searched: readonly TraceReasonCode[];
}

/** The result of {@link ask} — always one of these two, never a throw. */
export type Explanation = AnsweredExplanation | UnansweredExplanation;

/**
 * Codes that can answer each question.
 *
 * Declared as data so the mapping is reviewable in one place rather than scattered through
 * branches. A reason code absent from every entry here is a cause execution can record and nobody
 * can ever ask about — which the exhaustiveness test in `explanation.test.ts` fails on.
 */
export const QUESTION_CODES: Readonly<Record<ExplanationQuestion["kind"], readonly TraceReasonCode[]>> = {
  parameter_removed: [
    "parameter_excluded_by_capability",
    "parameter_removed_by_transform",
    "parameter_absent_from_event",
  ],
  destination_not_selected: [
    "destination_rule_not_matched",
    "destination_consent_denied",
    "destination_disabled",
    "destination_not_registered",
    "capability_unsupported",
  ],
  mapping_used: ["mapping_selected"],
  validation_failed: ["validation_rule_failed", "validation_rule_errored", "validation_rule_warned"],
  payload_transformed: ["transform_applied", "transform_skipped_by_condition", "transform_unknown"],
  not_delivered: [
    "delivery_attempt_failed",
    "delivery_retries_exhausted",
    "delivery_precondition_failed",
    "delivery_not_attempted",
  ],
  replay_blocked: ["replay_not_supported", "replay_refused"],
  stage_not_executed: ["stage_disabled_by_plan", "stage_not_reached"],
  fallback_applied: ["mapping_fallback_applied", "mapping_field_condition_failed"],
};

/**
 * Every (node, note) pair anywhere in the trace whose note carries one of `codes` — traversal only,
 * no scope filtering.
 *
 * Built on the trace's own public `notesWithCode`, which already groups by node; this only flattens
 * that grouping to one entry per note. Both {@link ask} and {@link unselectedDestinations} were
 * independently re-walking the trace with the same "scan every node, scan every note, filter by
 * code" shape before this was factored out — a second traversal that would have quietly drifted from
 * the first the moment one of them learned to skip `skipped`/`not_reached` nodes and the other did
 * not.
 */
function findingsForCodes(
  trace: ExecutionTrace,
  codes: readonly TraceReasonCode[],
): readonly { readonly node: TraceNode; readonly note: TraceNote }[] {
  return notesWithCode(trace, codes).flatMap(({ node, notes }) => notes.map((note) => ({ node, note })));
}

/**
 * Answers one question.
 *
 * Pure, and total: every question either yields recorded findings or an explicit "not recorded".
 * There is deliberately no throw — an explanation engine that fails while explaining a failure has
 * replaced the original diagnostic with its own.
 */
export function ask(trace: ExecutionTrace, question: ExplanationQuestion): Explanation {
  const codes = QUESTION_CODES[question.kind];
  const findings = findingsForCodes(trace, codes)
    .filter(({ node, note }) => matchesScope(trace, node, note, question))
    .map(({ node, note }) => toFinding(trace, node, note));

  return findings.length > 0
    ? { answered: true, question, findings }
    : { answered: false, question, code: "not_recorded", searched: codes };
}

/**
 * Whether a note is in scope for the question's subject.
 *
 * Subject matching is structural — an id compared against a recorded detail or a node label. It is
 * never a substring test against `message`, which would match "meta.capi" inside a sentence about
 * something else and produce a confident wrong answer.
 */
function matchesScope(
  trace: ExecutionTrace,
  node: TraceNode,
  note: TraceNote,
  question: ExplanationQuestion,
): boolean {
  switch (question.kind) {
    case "parameter_removed":
      return detailString(note, TRACE_DETAIL_KEYS.parameterId) === question.parameterId;

    case "stage_not_executed":
      return (
        detailString(note, TRACE_DETAIL_KEYS.stage) === question.stage || node.label === question.stage
      );

    case "destination_not_selected":
    case "mapping_used":
      return inDestination(trace, node, note, question.destination);

    case "validation_failed":
    case "payload_transformed":
    case "not_delivered":
    case "fallback_applied":
      // Unscoped by default: "why wasn't the event delivered?" is a legitimate question about the
      // whole execution, and narrowing it to a destination is the caller's choice, not a default.
      return (
        question.destination === undefined ||
        inDestination(trace, node, note, question.destination)
      );

    case "replay_blocked":
      return true;
  }
}

/** A note belongs to a destination by its own detail, or by sitting under that destination's node. */
function inDestination(
  trace: ExecutionTrace,
  node: TraceNode,
  note: TraceNote,
  destination: string,
): boolean {
  if (detailString(note, TRACE_DETAIL_KEYS.destination) === destination) return true;
  return ancestryOf(trace, node.path).some(
    (ancestor) => ancestor.kind === "destination" && ancestor.label === destination,
  );
}

function toFinding(trace: ExecutionTrace, node: TraceNode, note: TraceNote): ExplanationFinding {
  return {
    path: node.path,
    kind: node.kind,
    label: node.label,
    status: node.status,
    // The recorded object, not a copy and not a rendering. See the module note.
    note,
    ancestry: ancestryOf(trace, node.path).map((ancestor) => ancestor.path),
  };
}

// ---------------------------------------------------------------------------
// Convenience queries — the questions an operator actually opens the inspector to ask
// ---------------------------------------------------------------------------

/**
 * Every destination that was considered and not delivered to, with the recorded cause.
 *
 * The bulk form of `destination_not_selected`. Asking per destination requires already knowing which
 * ones to ask about, which is exactly what an operator staring at a missing conversion does not
 * know.
 */
export function unselectedDestinations(
  trace: ExecutionTrace,
): readonly { readonly destination: string; readonly findings: readonly ExplanationFinding[] }[] {
  const byDestination = new Map<string, ExplanationFinding[]>();

  for (const { node, note } of findingsForCodes(trace, QUESTION_CODES.destination_not_selected)) {
    const key = detailString(note, TRACE_DETAIL_KEYS.destination) ?? destinationOf(trace, node);
    if (key === undefined) continue;
    const list = byDestination.get(key) ?? [];
    list.push(toFinding(trace, node, note));
    byDestination.set(key, list);
  }

  return [...byDestination.entries()]
    .map(([destination, findings]) => ({ destination, findings }))
    .sort((a, b) => (a.destination < b.destination ? -1 : 1));
}

/** The destination node a node sits under, if any. */
function destinationOf(trace: ExecutionTrace, node: TraceNode): string | undefined {
  return ancestryOf(trace, node.path).find((ancestor) => ancestor.kind === "destination")?.label;
}

/**
 * Whether the plan and the trace describe the same execution.
 *
 * Cheap and worth doing before trusting any explanation: an answer read out of a trace produced by a
 * *different* plan is wrong in the most convincing possible way, because every node in it is
 * internally consistent. This compares identity only — it re-verifies nothing, because the plan's
 * own `verifyPlan` already owns that question and a second integrity rule here would drift from it.
 */
export function traceMatchesPlan(trace: ExecutionTrace, plan: ExecutionPlan): boolean {
  return trace.planId === plan.planId && trace.planFingerprint === plan.fingerprint;
}
