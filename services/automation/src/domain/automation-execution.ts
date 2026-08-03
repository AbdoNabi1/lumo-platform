import { Entity, type UniqueEntityId } from "@platform/domain";

/** The lifecycle of a single workflow execution. */
export type ExecutionStatusValue = "pending" | "running" | "succeeded" | "failed" | "retrying" | "dead_letter";

/** Allowed execution transitions (explicit + validated). Terminal: succeeded / dead_letter. */
const TRANSITIONS: Readonly<Record<ExecutionStatusValue, readonly ExecutionStatusValue[]>> = {
  pending: ["running"],
  running: ["succeeded", "failed"],
  failed: ["retrying", "dead_letter"],
  retrying: ["running"],
  succeeded: [],
  dead_letter: [],
};

export function canTransitionExecution(from: ExecutionStatusValue, to: ExecutionStatusValue): boolean {
  return TRANSITIONS[from].includes(to);
}

interface AutomationExecutionProps {
  /** The idempotency key (event id / schedule tick) — a duplicate trigger with the same key is deduped. */
  readonly idempotencyKey: string;
  status: ExecutionStatusValue;
  attempts: number;
  detail: string | null;
  readonly startedAt: Date;
  finishedAt: Date | null;
}

/**
 * A single execution of a workflow — an append-only-per-key record with a validated status lifecycle
 * (pending→running→succeeded / failed→retrying→…→dead_letter). Retry-safe: keyed by `idempotencyKey`.
 */
export class AutomationExecution extends Entity<AutomationExecutionProps> {
  static start(id: UniqueEntityId, idempotencyKey: string, startedAt: Date): AutomationExecution {
    return new AutomationExecution({ idempotencyKey, status: "pending", attempts: 0, detail: null, startedAt, finishedAt: null }, id);
  }

  static from(id: UniqueEntityId, props: { readonly idempotencyKey: string; readonly status: ExecutionStatusValue; readonly attempts: number; readonly detail: string | null; readonly startedAt: Date; readonly finishedAt: Date | null }): AutomationExecution {
    return new AutomationExecution({ ...props }, id);
  }

  /** Marks the execution running (a new attempt). */
  run(): void {
    this.transition("running");
    this.props.attempts += 1;
  }
  succeed(detail: string | null, at: Date): void {
    this.transition("succeeded");
    this.props.detail = detail;
    this.props.finishedAt = at;
  }
  fail(detail: string, at: Date): void {
    this.transition("failed");
    this.props.detail = detail;
    this.props.finishedAt = at;
  }
  retry(): void { this.transition("retrying"); }
  deadLetter(at: Date): void {
    this.transition("dead_letter");
    this.props.finishedAt = at;
  }

  get idempotencyKey(): string { return this.props.idempotencyKey; }
  get status(): ExecutionStatusValue { return this.props.status; }
  get attempts(): number { return this.props.attempts; }
  get detail(): string | null { return this.props.detail; }
  get startedAt(): Date { return this.props.startedAt; }
  get finishedAt(): Date | null { return this.props.finishedAt; }

  private transition(to: ExecutionStatusValue): void {
    if (!canTransitionExecution(this.props.status, to)) {
      throw new Error(`Execution cannot transition from "${this.props.status}" to "${to}"`);
    }
    this.props.status = to;
  }
}
