/**
 * ExecutionTrace (P5.5, constraints 7, 8) — the structured record of what execution actually did.
 *
 * ```
 * Registry → Resolution Kernel → Execution Planner → ExecutionPlan → Pipeline → ExecutionTrace
 * ```
 *
 * The plan says what *should* happen. The trace says what *did*. Together they answer every
 * debugging question without a registry, without the original process, and without re-running
 * anything — which is the only form of answer that still works months later, on a replayed event,
 * after the configuration has drifted.
 *
 * ## Why nothing here is a sentence to be parsed
 *
 * The tempting shape for a trace is a log line: `"meta.capi excluded: consent denied (marketing)"`.
 * It reads well and it is a dead end. Every consumer — the Explanation API, the inspector UI, an
 * alert rule that wants to count consent exclusions — has to re-extract the destination, the cause
 * and the purpose with a regex, and each consumer's regex rots independently the first time someone
 * improves the wording.
 *
 * So a trace node carries a machine-readable {@link TraceNote.code}, a structured
 * {@link TraceNote.detail}, and a `message` that exists **only** for a human reading the inspector.
 * No consumer in this package reads `message`, and none should: the code and the detail are the
 * contract, the message is presentation. That is the difference between a trace and a log.
 *
 * ## Why the reason is recorded at the decision, not derived afterwards
 *
 * A reason reconstructed later is a guess. Once routing has finished, "why was Pinterest not
 * selected?" can only be re-derived by re-evaluating the rule set — against today's inputs, which
 * are not the inputs that produced the decision. The information exists exactly once, at the instant
 * the branch is taken, and {@link TraceNote} is the place it is written down before it is gone. This
 * mirrors the same decision in `capability.ts`: a boolean cannot explain itself, so the refusal
 * carries its cause.
 *
 * ## Addressing: paths, not object identity
 *
 * Every node has a stable {@link TraceNode.path} (`destinations/meta.capi/mapping`). Explanations
 * reference nodes by path so an answer survives serialization — a trace read back from a JSON column
 * must be as navigable as the in-memory one, and object identity does not survive that trip.
 *
 * ## Relationship to `EventTimeline`
 *
 * They are deliberately different and neither replaces the other. {@link EventTimeline} (inspector)
 * is a **flat, chronological projection over persisted `EventRecord` history** — built after the
 * fact, ordered by wall clock, spanning retries recorded across separate processes. An
 * `ExecutionTrace` is the **hierarchical structure of one execution**, written *during* it, and it
 * keeps the nesting that makes causation legible: a payload failure sits under the destination it
 * belongs to rather than beside it. Flattening the trace produces something timeline-shaped; nothing
 * reconstructs the tree from a timeline, which is why the tree is what execution writes.
 */

import { canonicalize } from "../inspector/payload-integrity";

/**
 * A JSON-shaped value.
 *
 * Constrained rather than `unknown` because trace details are canonicalized for fingerprinting and
 * persisted as JSON. A `Date`, a `Map` or a class instance would survive the type checker, then
 * either throw in `canonicalize` or — worse — round-trip through storage as `{}` and silently empty
 * the very detail the node existed to record.
 */
export type TraceValue =
  | string
  | number
  | boolean
  | null
  | readonly TraceValue[]
  | { readonly [key: string]: TraceValue };

/** The structured payload of a {@link TraceNote} — what a consumer actually reads, never `message`. */
export type TraceDetail = { readonly [key: string]: TraceValue };

/**
 * Every reason a trace node can carry.
 *
 * A closed union, not an open string. Adding a reason is a deliberate edit here, which keeps the
 * Explanation API exhaustive: a new code that no explanation handles is a type error rather than a
 * question that silently returns "unknown" in production.
 */
export type TraceReasonCode =
  // --- plan / stage ---------------------------------------------------------
  | "stage_disabled_by_plan"
  | "stage_not_reached"
  | "plan_fingerprint_mismatch"
  // --- validation -----------------------------------------------------------
  | "validation_rule_failed"
  | "validation_rule_warned"
  | "validation_rule_errored"
  // --- parameters -----------------------------------------------------------
  | "parameter_absent_from_event"
  | "parameter_excluded_by_capability"
  | "parameter_removed_by_transform"
  // --- transformations ------------------------------------------------------
  | "transform_applied"
  | "transform_unknown"
  | "transform_skipped_by_condition"
  // --- capabilities ---------------------------------------------------------
  | "capability_unsupported"
  // --- routing --------------------------------------------------------------
  | "destination_selected"
  | "destination_rule_not_matched"
  | "destination_consent_denied"
  | "destination_disabled"
  | "destination_not_registered"
  // --- mapping / payload ----------------------------------------------------
  | "mapping_selected"
  | "mapping_field_missing_required"
  | "mapping_field_condition_failed"
  | "mapping_fallback_applied"
  // --- delivery -------------------------------------------------------------
  | "delivery_succeeded"
  | "delivery_attempt_failed"
  | "delivery_retries_exhausted"
  | "delivery_precondition_failed"
  | "delivery_not_attempted"
  // --- replay ---------------------------------------------------------------
  | "replay_not_supported"
  | "replay_refused"
  | "replay_permitted"
  // --- result ---------------------------------------------------------------
  | "completed"
  | "completed_with_warnings"
  | "aborted";

/**
 * One recorded fact about a node.
 *
 * `code` and `detail` are the contract; `message` is for the human reading the inspector at 2am and
 * is never parsed. See the module note.
 */
export interface TraceNote {
  readonly code: TraceReasonCode;
  readonly message: string;
  readonly detail?: TraceDetail;
}

/**
 * A node's outcome.
 *
 * `skipped` and `not_reached` are separate on purpose. A stage the plan disabled (`skipped`) is a
 * decision with a recorded reason; a stage execution never got to because an earlier one aborted
 * (`not_reached`) is an absence of information. Collapsing them into one status makes "why was
 * hashing not executed?" answerable in one case and quietly wrong in the other.
 */
export type TraceStatus = "ok" | "warning" | "skipped" | "failed" | "not_reached";

/** The node kinds, matching the fixed hierarchy in the constraint. */
export type TraceNodeKind =
  | "execution"
  | "planning"
  | "resolution"
  | "validation"
  | "parameters"
  | "mapping"
  | "transformations"
  | "capabilities"
  | "routing"
  | "destinations"
  | "destination"
  | "payload"
  | "delivery"
  | "retry"
  | "result"
  | "timing"
  | "replay"
  | "final_result";

/**
 * One node of the trace.
 *
 * Timing is on every node rather than only on the leaves so a slow execution can be narrowed by
 * descending the tree — the question "where did the 800ms go?" is answered by comparing a parent's
 * duration to the sum of its children, which requires both to be recorded.
 */
export interface TraceNode {
  readonly kind: TraceNodeKind;
  /** Stable dotted/slashed address, unique within the trace. See the module note on addressing. */
  readonly path: string;
  /** Discriminator within a kind — the destination key on a `destination` node, the stage name on a stage. */
  readonly label: string;
  readonly status: TraceStatus;
  readonly start: string;
  readonly end: string;
  readonly durationMs: number;
  /** Why this node has this status. Recorded at the decision; never derived later. */
  readonly reason?: TraceNote;
  readonly warnings: readonly TraceNote[];
  readonly errors: readonly TraceNote[];
  readonly children: readonly TraceNode[];
}

/**
 * The complete trace of one execution.
 *
 * `planFingerprint` is copied from the plan rather than referenced, for the same reason the plan
 * inlines everything: a trace must remain interpretable when the plan that produced it is no longer
 * reachable. It is also what makes "was this event processed under the plan we think it was?"
 * checkable from the trace alone.
 */
export interface ExecutionTrace {
  readonly traceId: string;
  readonly eventId: string;
  readonly eventName: string;
  readonly planId: string;
  readonly planFingerprint: string;
  readonly root: TraceNode;
  readonly start: string;
  readonly end: string;
  readonly durationMs: number;
  readonly status: TraceStatus;
}

/** Bumped when the trace's shape or semantics change. */
export const EXECUTION_TRACE_VERSION = 1;

/**
 * The detail keys the executor writes and the Explanation API reads.
 *
 * Shared vocabulary, declared once. The producer and the consumer of a detail are in different
 * files and are edited months apart; without a single declaration, one side writes `destination`
 * and the other reads `destinationKey`, and the failure is a query that silently returns nothing —
 * indistinguishable from "this genuinely never happened", which is the one answer an explanation
 * must never get wrong.
 */
export const TRACE_DETAIL_KEYS = {
  destination: "destination",
  parameterId: "parameterId",
  stage: "stage",
  ruleId: "ruleId",
  transform: "transform",
  target: "target",
  mappingKey: "mappingKey",
  purpose: "purpose",
  capability: "capability",
} as const;

/** One of the shared detail keys, e.g. `"destination"` — the valid second argument to {@link detailString}. */
export type TraceDetailKey = (typeof TRACE_DETAIL_KEYS)[keyof typeof TRACE_DETAIL_KEYS];

/** Reads a string detail, or `undefined`. Non-string values are not coerced — see {@link TraceValue}. */
export function detailString(note: TraceNote, key: TraceDetailKey): string | undefined {
  const value = note.detail?.[key];
  return typeof value === "string" ? value : undefined;
}

/**
 * Canonical child order under the root.
 *
 * Exported as data so the executor cannot invent a section and a reader can rely on the shape. It
 * mirrors `PLANNABLE_STAGES` in intent: the structure is a contract, not an emergent property of
 * whatever order the executor happened to write things in.
 */
export const TRACE_SECTIONS: readonly TraceNodeKind[] = [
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
];

/** Child order under each `destination` node. */
export const DESTINATION_SECTIONS: readonly TraceNodeKind[] = [
  "validation",
  "mapping",
  "payload",
  "delivery",
  "retry",
  "result",
  "timing",
];

// ---------------------------------------------------------------------------
// Navigation — the primitives every consumer shares
// ---------------------------------------------------------------------------

/**
 * Depth-first walk, parents before children.
 *
 * One traversal, used by every query below and by the Explanation API. A second traversal written
 * inline somewhere else would eventually disagree with this one about ordering, and an explanation
 * that returns nodes in a different order than the inspector renders them is a bug that takes a long
 * time to be believed.
 */
export function* walkTrace(node: TraceNode): Generator<TraceNode> {
  yield node;
  for (const child of node.children) yield* walkTrace(child);
}

/** The node at an exact path, or `null`. */
export function nodeAt(trace: ExecutionTrace, path: string): TraceNode | null {
  for (const node of walkTrace(trace.root)) {
    if (node.path === path) return node;
  }
  return null;
}

/** Every node of a kind, in traversal order. */
export function nodesOfKind(trace: ExecutionTrace, kind: TraceNodeKind): readonly TraceNode[] {
  return [...walkTrace(trace.root)].filter((node) => node.kind === kind);
}

/**
 * Every node carrying a note with one of `codes`, paired with the matching notes.
 *
 * The pairing matters: a node can carry several notes, and returning the node alone would force the
 * caller to re-scan it and re-apply the same filter — the beginning of the divergence this module
 * exists to prevent.
 */
export function notesWithCode(
  trace: ExecutionTrace,
  codes: readonly TraceReasonCode[],
): readonly { readonly node: TraceNode; readonly notes: readonly TraceNote[] }[] {
  const wanted = new Set<TraceReasonCode>(codes);
  const found: { node: TraceNode; notes: TraceNote[] }[] = [];

  for (const node of walkTrace(trace.root)) {
    const notes = allNotes(node).filter((note) => wanted.has(note.code));
    if (notes.length > 0) found.push({ node, notes });
  }

  return found;
}

/** A node's reason, warnings and errors as one list — reason first, because it is the primary fact. */
export function allNotes(node: TraceNode): readonly TraceNote[] {
  return [...(node.reason === undefined ? [] : [node.reason]), ...node.errors, ...node.warnings];
}

/**
 * The path from the root down to `path`, inclusive.
 *
 * An explanation returns this rather than a bare node so the answer carries its own context: "the
 * mapping failed" is not actionable, "under `destinations/meta.capi`, the `mapping` node failed" is.
 */
export function ancestryOf(trace: ExecutionTrace, path: string): readonly TraceNode[] {
  const chain: TraceNode[] = [];

  const descend = (node: TraceNode): boolean => {
    chain.push(node);
    if (node.path === path) return true;
    for (const child of node.children) {
      if (descend(child)) return true;
    }
    chain.pop();
    return false;
  };

  return descend(trace.root) ? chain : [];
}

/**
 * Canonical digest of a trace.
 *
 * Reuses `canonicalize` — the same serializer that digests payloads and fingerprints plans. Two
 * traces of the same deterministic execution must digest identically, which is what makes replay
 * divergence detectable rather than a matter of opinion. Timing is excluded for the obvious reason:
 * it is the one part of a deterministic execution that legitimately differs between runs, and
 * including it would make every replay look divergent.
 */
export function fingerprintTrace(trace: ExecutionTrace): string {
  return canonicalize(stripTiming(trace.root));
}

function stripTiming(node: TraceNode): TraceValue {
  return {
    kind: node.kind,
    path: node.path,
    label: node.label,
    status: node.status,
    ...(node.reason === undefined ? {} : { reason: noteValue(node.reason) }),
    warnings: node.warnings.map(noteValue),
    errors: node.errors.map(noteValue),
    children: node.children.map(stripTiming),
  };
}

/**
 * `message` is excluded from the digest.
 *
 * Deliberate: improving the wording of an operator-facing message must not make two otherwise
 * identical executions look divergent. Only the code and the structured detail are semantic — which
 * is the same reason no consumer parses the message.
 */
function noteValue(note: TraceNote): TraceValue {
  return {
    code: note.code,
    ...(note.detail === undefined ? {} : { detail: note.detail }),
  };
}
