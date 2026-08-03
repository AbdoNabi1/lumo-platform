import { Entity, type UniqueEntityId } from "@platform/domain";

/** The per-item inspection outcome. */
export type InspectionOutcome = "accepted" | "rejected";

interface ReturnInspectionProps {
  /** The return item (order line ref) this inspection result is for. */
  readonly itemRef: string;
  readonly outcome: InspectionOutcome;
  readonly note?: string;
  readonly inspectedAt: Date;
}

/**
 * A per-item inspection result recorded on a return. Inspection updates are **idempotent** — the application
 * keys results by `itemRef`, so re-inspecting an item replaces its result rather than appending a duplicate.
 */
export class ReturnInspection extends Entity<ReturnInspectionProps> {
  static create(id: UniqueEntityId, itemRef: string, outcome: InspectionOutcome, inspectedAt: Date, note?: string): ReturnInspection {
    return new ReturnInspection({ itemRef, outcome, inspectedAt, ...(note !== undefined ? { note } : {}) }, id);
  }

  get itemRef(): string {
    return this.props.itemRef;
  }
  get outcome(): InspectionOutcome {
    return this.props.outcome;
  }
  get note(): string | undefined {
    return this.props.note;
  }
  get inspectedAt(): Date {
    return this.props.inspectedAt;
  }
}
