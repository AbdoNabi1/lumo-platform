import { AggregateRoot, BusinessRuleError, type UniqueEntityId } from "@platform/domain";
import { ModelTransitioned, type RecommendationEventName } from "./events/model-transitioned.event";
import { ModelStatus, canTransitionModel, type ModelStatusValue } from "./value-objects/model-status";
import type { RecommendationSet } from "./value-objects/recommendation-set";
import type { RecommendationStrategy } from "./value-objects/recommendation-strategy";

interface RecommendationModelProps {
  readonly modelKey: string;
  readonly strategy: RecommendationStrategy;
  status: ModelStatus;
  readonly sets: RecommendationSet[];
}

/**
 * The recommendation-model aggregate — owns the model + its generated **relationship sets** (anchor → scored
 * product refs). It NEVER owns products (Catalog is the source of truth); it stores relationships only, ranked
 * over the shared index (ADR-0020). Generation is event-driven (a use case consumes interaction events and
 * regenerates sets). It calculates no pricing and modifies no order.
 */
export class RecommendationModel extends AggregateRoot<RecommendationModelProps> {
  static create(id: UniqueEntityId, modelKey: string, strategy: RecommendationStrategy, eventId: string, occurredAt: Date): RecommendationModel {
    if (modelKey.trim().length === 0) throw new BusinessRuleError("A recommendation model needs a key");
    const model = new RecommendationModel({ modelKey, strategy, status: ModelStatus.draft(), sets: [] }, id);
    model.emit("recommendations.model.created", eventId, occurredAt);
    return model;
  }

  /** Rebuilds a persisted model — no events, `version` carried (ADR-0003, G-12). */
  static reconstitute(
    id: UniqueEntityId,
    base: { readonly modelKey: string; readonly strategy: RecommendationStrategy; readonly status: ModelStatus; readonly version: number },
    extras: { readonly sets?: readonly RecommendationSet[] } = {},
  ): RecommendationModel {
    return new RecommendationModel({ modelKey: base.modelKey, strategy: base.strategy, status: base.status, sets: [...(extras.sets ?? [])] }, id, base.version);
  }

  train(eventId: string, occurredAt: Date): void { this.apply("training", "recommendations.model.trained", eventId, occurredAt); }
  activate(eventId: string, occurredAt: Date): void { this.apply("active", "recommendations.model.activated", eventId, occurredAt); }
  retire(eventId: string, occurredAt: Date): void { this.apply("retired", "recommendations.model.retired", eventId, occurredAt); }

  /** Upserts a generated recommendation set for its anchor (replace) — the model must be active. Idempotent by anchor. */
  generateSet(set: RecommendationSet, eventId: string, occurredAt: Date): void {
    if (this.props.status.value !== "active") throw new BusinessRuleError("Only an active model can generate recommendations");
    const index = this.props.sets.findIndex((s) => s.anchorRef === set.anchorRef);
    if (index >= 0) this.props.sets.splice(index, 1, set);
    else this.props.sets.push(set);
    this.emit("recommendations.set.generated", eventId, occurredAt, { anchorRef: set.anchorRef, itemCount: set.items.length });
  }

  /** Clears the recommendation set for an anchor. */
  clearSet(anchorRef: string, eventId: string, occurredAt: Date): void {
    const index = this.props.sets.findIndex((s) => s.anchorRef === anchorRef);
    if (index < 0) throw new BusinessRuleError(`No recommendation set for anchor "${anchorRef}"`);
    this.props.sets.splice(index, 1);
    this.emit("recommendations.set.cleared", eventId, occurredAt, { anchorRef });
  }

  setFor(anchorRef: string): RecommendationSet | null {
    return this.props.sets.find((s) => s.anchorRef === anchorRef) ?? null;
  }

  get modelKey(): string { return this.props.modelKey; }
  get strategy(): RecommendationStrategy { return this.props.strategy; }
  get status(): ModelStatus { return this.props.status; }
  get sets(): readonly RecommendationSet[] { return this.props.sets; }

  private apply(to: ModelStatusValue, event: RecommendationEventName, eventId: string, occurredAt: Date): void {
    if (!canTransitionModel(this.props.status.value, to)) {
      throw new BusinessRuleError(`Recommendation model cannot transition from "${this.props.status.value}" to "${to}"`);
    }
    this.props.status = ModelStatus.from(to);
    this.emit(event, eventId, occurredAt);
  }

  private emit(event: RecommendationEventName, eventId: string, occurredAt: Date, extras: { readonly anchorRef?: string; readonly itemCount?: number } = {}): void {
    this.addDomainEvent(
      new ModelTransitioned(
        { eventId, aggregateId: this.id, occurredAt },
        { modelId: this.id.toString(), modelKey: this.props.modelKey, strategy: this.props.strategy.kind, event, status: this.props.status.value, setCount: this.props.sets.length, ...(extras.anchorRef !== undefined ? { anchorRef: extras.anchorRef } : {}), ...(extras.itemCount !== undefined ? { itemCount: extras.itemCount } : {}) },
      ),
    );
  }
}
