import { AggregateRoot, BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { FlagTransitioned, type FlagEventName } from "./events/flag-transitioned.event";
import { FlagChange, type FlagChangeKind } from "./flag-change";
import { type FeatureEnvironment } from "./value-objects/feature-environment";
import { FeatureEvaluation, type FeatureRule } from "./value-objects/feature-rule";
import { canTransitionFlag, FlagStatus, type FlagStatusValue } from "./value-objects/flag-status";

/** The context a flag is evaluated against (extends the `@platform/feature-flags` EvaluationContext). */
export interface FlagEvaluationContext {
  readonly subjectId: string;
  readonly tenantId?: string;
  readonly attributes?: Readonly<Record<string, string>>;
}

/** Deterministic 0-99 bucket for `key:subjectId` (FNV-1a) — stable percentage rollout without stored state. */
function bucketOf(key: string, subjectId: string): number {
  let hash = 2166136261;
  const input = `${key}:${subjectId}`;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash) % 100;
}

interface FeatureFlagProps {
  readonly key: string;
  readonly description: string;
  status: FlagStatus;
  readonly environments: Map<string, FeatureEnvironment>;
  readonly rules: FeatureRule[];
  readonly changes: FlagChange[];
}

/**
 * The feature-flag aggregate — the production source of truth behind the `@platform/feature-flags` contract.
 * It owns rollout (percentage + per-environment overrides), targeting rules (tenant/user/attribute), the kill
 * switch and an append-only audit history. Evaluation is deterministic and side-effect-free. It NEVER owns
 * experiments (Experimentation owns analysis only) and never modifies business entities.
 */
export class FeatureFlag extends AggregateRoot<FeatureFlagProps> {
  static create(id: UniqueEntityId, key: string, description: string, actorRef: string, eventId: string, occurredAt: Date): FeatureFlag {
    if (key.trim().length === 0) throw new BusinessRuleError("A feature flag needs a key");
    const flag = new FeatureFlag({ key: key.trim(), description, status: FlagStatus.active(), environments: new Map(), rules: [], changes: [] }, id);
    flag.record("created", key, actorRef, occurredAt);
    flag.emit("feature_flags.flag.created", eventId, occurredAt);
    return flag;
  }

  /** Rebuilds a persisted flag — no events, `version` carried (ADR-0003, G-12). */
  static reconstitute(
    id: UniqueEntityId,
    base: { readonly key: string; readonly description: string; readonly status: FlagStatus; readonly version: number },
    extras: { readonly environments?: readonly FeatureEnvironment[]; readonly rules?: readonly FeatureRule[]; readonly changes?: readonly FlagChange[] } = {},
  ): FeatureFlag {
    const environments = new Map<string, FeatureEnvironment>();
    for (const env of extras.environments ?? []) environments.set(env.name, env);
    return new FeatureFlag({ key: base.key, description: base.description, status: base.status, environments, rules: [...(extras.rules ?? [])], changes: [...(extras.changes ?? [])] }, id, base.version);
  }

  /** Sets (or overrides) a flag's configuration in an environment. */
  setEnvironment(environment: FeatureEnvironment, actorRef: string, eventId: string, occurredAt: Date): void {
    this.requireMutable();
    this.props.environments.set(environment.name, environment);
    this.record("environment_updated", environment.name, actorRef, occurredAt);
    this.emit("feature_flags.flag.environment_updated", eventId, occurredAt, environment.name);
  }

  /** Adds a targeting rule (evaluated before percentage rollout, in order). */
  addRule(rule: FeatureRule, actorRef: string, eventId: string, occurredAt: Date): void {
    this.requireMutable();
    this.props.rules.push(rule);
    this.record("rule_added", rule.kind, actorRef, occurredAt);
    this.emit("feature_flags.flag.rule_added", eventId, occurredAt);
  }

  /** Trips the kill switch — the flag evaluates `false` everywhere until restored. */
  kill(actorRef: string, eventId: string, occurredAt: Date): void { this.apply("killed", "feature_flags.flag.killed", "killed", actorRef, eventId, occurredAt); }
  restore(actorRef: string, eventId: string, occurredAt: Date): void { this.apply("active", "feature_flags.flag.restored", "restored", actorRef, eventId, occurredAt); }
  archive(actorRef: string, eventId: string, occurredAt: Date): void { this.apply("archived", "feature_flags.flag.archived", "archived", actorRef, eventId, occurredAt); }

  /**
   * Evaluates the flag against a context — deterministic + side-effect-free. Order: kill switch → environment
   * enabled → first matching rule → percentage rollout → default off.
   */
  evaluate(environment: string, context: FlagEvaluationContext): FeatureEvaluation {
    if (this.props.status.value === "killed") return FeatureEvaluation.of(false, "killed");
    const env = this.props.environments.get(environment);
    if (env === undefined || !env.enabled) return FeatureEvaluation.of(false, "environment_disabled");
    for (const rule of this.props.rules) {
      if (rule.matches(context)) return FeatureEvaluation.of(rule.enabled, "rule");
    }
    if (env.rolloutPercentage >= 100) return FeatureEvaluation.of(true, "rollout");
    if (env.rolloutPercentage <= 0) return FeatureEvaluation.of(false, "rollout");
    return FeatureEvaluation.of(bucketOf(this.props.key, context.subjectId) < env.rolloutPercentage, "rollout");
  }

  get key(): string { return this.props.key; }
  get description(): string { return this.props.description; }
  get status(): FlagStatus { return this.props.status; }
  get environments(): readonly FeatureEnvironment[] { return [...this.props.environments.values()]; }
  get rules(): readonly FeatureRule[] { return this.props.rules; }
  get changes(): readonly FlagChange[] { return this.props.changes; }

  private requireMutable(): void {
    if (this.props.status.value === "archived") throw new BusinessRuleError("An archived flag cannot be changed");
  }

  private apply(to: FlagStatusValue, event: FlagEventName, change: FlagChangeKind, actorRef: string, eventId: string, occurredAt: Date): void {
    if (!canTransitionFlag(this.props.status.value, to)) {
      throw new BusinessRuleError(`Feature flag cannot transition from "${this.props.status.value}" to "${to}"`);
    }
    this.props.status = FlagStatus.from(to);
    this.record(change, this.props.key, actorRef, occurredAt);
    this.emit(event, eventId, occurredAt);
  }

  private record(kind: FlagChangeKind, detail: string, actorRef: string, occurredAt: Date): void {
    this.props.changes.push(FlagChange.create(UniqueEntityId.from(`${this.id.toString()}-chg-${this.props.changes.length + 1}`), kind, detail, actorRef, occurredAt));
  }

  private emit(event: FlagEventName, eventId: string, occurredAt: Date, environment?: string): void {
    this.addDomainEvent(
      new FlagTransitioned(
        { eventId, aggregateId: this.id, occurredAt },
        { flagId: this.id.toString(), key: this.props.key, event, status: this.props.status.value, ...(environment !== undefined ? { environment } : {}) },
      ),
    );
  }
}
