/**
 * ExecutionTrace builder — the only writer of a {@link ExecutionTrace}.
 *
 * The trace type is deeply immutable, which is right for every consumer and useless for the one
 * producer: execution discovers the trace incrementally, in the order stages run. So the mutation is
 * confined here, behind an API that can only append, and the result is frozen once at
 * {@link TraceBuilder.seal}. Nothing outside this file constructs a `TraceNode`.
 *
 * ## Why status is derived rather than stated
 *
 * {@link TraceNodeBuilder.close} takes no status by default and computes one: any error → `failed`,
 * any warning → `warning`, otherwise `ok`. Letting each call site state its own status sounds
 * harmless and reliably produces a node that records an error and closes `ok`, because the two
 * statements sit twenty lines apart and only one of them gets updated. Deriving it makes that
 * contradiction unrepresentable.
 *
 * An explicit status is still accepted for the cases derivation cannot know — `skipped` (a plan
 * decision, which is not an error) and `not_reached` (an absence, see `trace.ts`).
 *
 * ## Why an unclosed node is not an error
 *
 * `seal()` closes anything still open. Execution can abort mid-stage — that is precisely when the
 * trace matters most — and a builder that threw "node still open" while unwinding a real failure
 * would replace the diagnostic with its own. The trace is a record, not a second opportunity to
 * fail.
 */

import type { ExecutionPlan } from "./plan";
import { freezePlan } from "./plan";
import type {
  ExecutionTrace,
  TraceDetail,
  TraceNode,
  TraceNodeKind,
  TraceNote,
  TraceReasonCode,
  TraceStatus,
} from "./trace";

/** Injected so tests are deterministic and replay can trace against the original instants. */
export interface TraceClock {
  now(): Date;
}

export interface TraceBuilderInput {
  readonly traceId: string;
  readonly eventId: string;
  readonly plan: ExecutionPlan;
  readonly clock: TraceClock;
}

/** A note before it has been placed on a node. */
export interface NoteInput {
  readonly code: TraceReasonCode;
  readonly message: string;
  readonly detail?: TraceDetail;
}

/**
 * Appends to one node.
 *
 * Deliberately not an object you can read back: a caller that could inspect a half-built node would
 * start branching on it, and execution would then depend on its own trace — turning a diagnostic
 * into a control input, which is how a "read-only" record quietly becomes load-bearing.
 */
export interface TraceNodeBuilder {
  readonly path: string;
  /** Opens a child. `label` defaults to the kind, which is right for the single-instance sections. */
  child(kind: TraceNodeKind, label?: string): TraceNodeBuilder;
  /** Records *the* reason for this node's status. Last write wins; see {@link MutableNode.reason}. */
  reason(note: NoteInput): TraceNodeBuilder;
  warn(note: NoteInput): TraceNodeBuilder;
  error(note: NoteInput): TraceNodeBuilder;
  /** Closes with a derived status, or the one given. Idempotent — a second call is ignored. */
  close(status?: TraceStatus): void;
  /** Closes as `skipped`, recording why. The plan's `skipReason` is the usual source. */
  skip(note: NoteInput): void;
  /** Closes as `not_reached`. An absence of information, not a decision — see `trace.ts`. */
  notReached(note: NoteInput): void;
}

interface MutableNode {
  readonly kind: TraceNodeKind;
  readonly path: string;
  readonly label: string;
  readonly start: string;
  readonly startMs: number;
  end?: string;
  durationMs?: number;
  status?: TraceStatus;
  /**
   * Overwritten rather than accumulated. A node has exactly one reason for its status; recording a
   * list would leave every consumer to decide which one is *the* cause, and they would not all
   * decide the same way. Additional facts belong in `warnings`/`errors`.
   */
  reason?: TraceNote;
  readonly warnings: TraceNote[];
  readonly errors: TraceNote[];
  readonly children: MutableNode[];
}

/**
 * Builds one trace.
 *
 * The root is open from construction, so a caller can never produce a trace with no root — the shape
 * is guaranteed by the constructor rather than by remembering to call `begin()`.
 */
export class TraceBuilder {
  readonly #clock: TraceClock;
  readonly #root: MutableNode;
  readonly #input: TraceBuilderInput;
  /** Guards against two children claiming one path; see {@link TraceBuilder.uniquePath}. */
  readonly #paths = new Set<string>();

  constructor(input: TraceBuilderInput) {
    this.#input = input;
    this.#clock = input.clock;
    // The root's address is empty: it *is* the trace, so it occupies no path segment. Prefixing
    // every path with a constant `execution/` would lengthen each one while distinguishing nothing.
    this.#root = this.#newNode("execution", "execution", null);
  }

  /** Opens a top-level section. */
  section(kind: TraceNodeKind, label?: string): TraceNodeBuilder {
    return this.#builderFor(this.#root).child(kind, label);
  }

  /**
   * Seals the trace.
   *
   * Closes anything still open, then deep-freezes. The freeze reuses `freezePlan` — the platform's
   * one deep-freeze implementation. It is named for its first caller rather than for what it does,
   * and reusing it under that name is still correct: a second `deepFreeze` copied here to read
   * better is exactly the duplicated primitive the global constraint forbids, and the two would
   * eventually disagree about how to handle an array of frozen objects.
   */
  seal(): ExecutionTrace {
    this.#closeNode(this.#root);
    const root = this.#freezeNode(this.#root);

    return freezePlan<ExecutionTrace>({
      traceId: this.#input.traceId,
      eventId: this.#input.eventId,
      eventName: this.#input.plan.eventName,
      planId: this.#input.plan.planId,
      planFingerprint: this.#input.plan.fingerprint,
      root,
      start: root.start,
      end: root.end,
      durationMs: root.durationMs,
      status: root.status,
    });
  }

  /** `parentPath` is `null` for the root, `""` for a top-level section's parent, else the parent's path. */
  #newNode(kind: TraceNodeKind, label: string, parentPath: string | null): MutableNode {
    const now = this.#clock.now();
    const path = this.#uniquePath(
      parentPath === null ? "" : parentPath === "" ? label : `${parentPath}/${label}`,
    );
    this.#paths.add(path);

    return {
      kind,
      path,
      label,
      start: now.toISOString(),
      startMs: now.getTime(),
      warnings: [],
      errors: [],
      children: [],
    };
  }

  /**
   * Ensures paths are unique.
   *
   * Two nodes with one path would make `nodeAt` return whichever came first, and an explanation
   * would then point at the wrong node while looking entirely correct. A retry loop opening a
   * per-attempt child is the realistic way this happens, so the collision is resolved rather than
   * left to chance.
   */
  #uniquePath(candidate: string): string {
    if (!this.#paths.has(candidate)) return candidate;
    let suffix = 2;
    while (this.#paths.has(`${candidate}#${String(suffix)}`)) suffix += 1;
    return `${candidate}#${String(suffix)}`;
  }

  #closeNode(node: MutableNode, status?: TraceStatus): void {
    if (node.status !== undefined) return;
    for (const child of node.children) this.#closeNode(child);

    const now = this.#clock.now();
    node.end = now.toISOString();
    node.durationMs = Math.max(0, now.getTime() - node.startMs);
    node.status = status ?? deriveStatus(node);
  }

  #freezeNode(node: MutableNode): TraceNode {
    return {
      kind: node.kind,
      path: node.path,
      label: node.label,
      status: node.status ?? "ok",
      start: node.start,
      end: node.end ?? node.start,
      durationMs: node.durationMs ?? 0,
      ...(node.reason === undefined ? {} : { reason: node.reason }),
      warnings: [...node.warnings],
      errors: [...node.errors],
      children: node.children.map((child) => this.#freezeNode(child)),
    };
  }

  #builderFor(node: MutableNode): TraceNodeBuilder {
    const self = this;

    return {
      path: node.path,

      child(kind: TraceNodeKind, label?: string): TraceNodeBuilder {
        const created = self.#newNode(kind, label ?? kind, node.path);
        node.children.push(created);
        return self.#builderFor(created);
      },

      reason(note: NoteInput): TraceNodeBuilder {
        node.reason = toNote(note);
        return this;
      },

      warn(note: NoteInput): TraceNodeBuilder {
        node.warnings.push(toNote(note));
        return this;
      },

      error(note: NoteInput): TraceNodeBuilder {
        node.errors.push(toNote(note));
        return this;
      },

      close(status?: TraceStatus): void {
        self.#closeNode(node, status);
      },

      skip(note: NoteInput): void {
        node.reason = toNote(note);
        self.#closeNode(node, "skipped");
      },

      notReached(note: NoteInput): void {
        node.reason = toNote(note);
        self.#closeNode(node, "not_reached");
      },
    };
  }
}

/**
 * A node's status from what it recorded.
 *
 * Children participate: a `destinations` node whose every child failed has recorded no error of its
 * own, and reporting it `ok` would make the tree contradict itself — a green parent over red
 * children is the exact shape that lets a failure go unnoticed in a UI that collapses by default.
 *
 * `skipped` and `not_reached` children are excluded from that rollup. Both are non-events: a plan
 * that disabled hashing has not made the execution worse, and treating either as a failure would
 * make every optimized plan look broken.
 */
function deriveStatus(node: MutableNode): TraceStatus {
  if (node.errors.length > 0) return "failed";

  const relevant = node.children.filter(
    (child) => child.status !== "skipped" && child.status !== "not_reached",
  );

  if (relevant.some((child) => child.status === "failed")) return "failed";
  if (node.warnings.length > 0) return "warning";
  if (relevant.some((child) => child.status === "warning")) return "warning";
  return "ok";
}

function toNote(note: NoteInput): TraceNote {
  return {
    code: note.code,
    message: note.message,
    ...(note.detail === undefined ? {} : { detail: note.detail }),
  };
}

/** Opens a builder. A function rather than bare `new` so the construction site reads as an action. */
export function startTrace(input: TraceBuilderInput): TraceBuilder {
  return new TraceBuilder(input);
}
