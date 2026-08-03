import { Entity, type UniqueEntityId } from "@platform/domain";

/** The kind of a recorded flag configuration change. */
export type FlagChangeKind = "created" | "environment_updated" | "rule_added" | "killed" | "restored" | "archived";

interface FlagChangeProps {
  readonly kind: FlagChangeKind;
  /** A short human-readable detail (e.g. the environment name) — no PII. */
  readonly detail: string;
  /** The actor that made the change (a bare operator ref) or "system". */
  readonly actorRef: string;
  readonly occurredAt: Date;
}

/**
 * An append-only entry in a flag's audit history. Never mutated — every configuration change (enable/disable,
 * rollout, rule, kill/restore, archive) with who and when.
 */
export class FlagChange extends Entity<FlagChangeProps> {
  static create(id: UniqueEntityId, kind: FlagChangeKind, detail: string, actorRef: string, occurredAt: Date): FlagChange {
    return new FlagChange({ kind, detail, actorRef, occurredAt }, id);
  }

  get kind(): FlagChangeKind { return this.props.kind; }
  get detail(): string { return this.props.detail; }
  get actorRef(): string { return this.props.actorRef; }
  get occurredAt(): Date { return this.props.occurredAt; }
}
