import { Entity, type UniqueEntityId } from "@platform/domain";

interface TrackingEventProps {
  /** Carrier tracking code/state (e.g. `in_transit`, `out_for_delivery`) — a reference string, not a status VO. */
  readonly code: string;
  /** Optional human-readable description from the carrier scan. */
  readonly description?: string;
  /** Optional coarse location (carrier hub/city) — never a customer address (no PII). */
  readonly location?: string;
  readonly occurredAt: Date;
}

/**
 * An append-only entry in a shipment's tracking history — one carrier scan/update. Never mutated; the
 * chronological record of the shipment's journey as reported by the carrier (via push or webhook).
 */
export class TrackingEvent extends Entity<TrackingEventProps> {
  static create(id: UniqueEntityId, code: string, occurredAt: Date, extras: { readonly description?: string; readonly location?: string } = {}): TrackingEvent {
    return new TrackingEvent(
      { code, occurredAt, ...(extras.description !== undefined ? { description: extras.description } : {}), ...(extras.location !== undefined ? { location: extras.location } : {}) },
      id,
    );
  }

  get code(): string {
    return this.props.code;
  }
  get description(): string | undefined {
    return this.props.description;
  }
  get location(): string | undefined {
    return this.props.location;
  }
  get occurredAt(): Date {
    return this.props.occurredAt;
  }
}
