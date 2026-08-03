import { AggregateRoot, BusinessRuleError, type UniqueEntityId } from "@platform/domain";
import { ReportingTransitioned, type ReportingEventName } from "./events/reporting-transitioned.event";
import { canTransitionDashboard, DashboardStatus, type DashboardStatusValue } from "./value-objects/statuses";

/** A tile on a dashboard — references a report definition (Reporting owns no product/business data). */
export interface DashboardTile {
  readonly definitionRef: string;
  readonly title: string;
  readonly position: number;
}

interface DashboardProps {
  readonly key: string;
  readonly name: string;
  readonly tiles: DashboardTile[];
  status: DashboardStatus;
}

/** A dashboard — a named, ordered collection of report-definition tiles. Owns layout only; references reports. */
export class Dashboard extends AggregateRoot<DashboardProps> {
  static create(id: UniqueEntityId, key: string, name: string, eventId: string, occurredAt: Date): Dashboard {
    if (key.trim().length === 0) throw new BusinessRuleError("A dashboard needs a key");
    const dashboard = new Dashboard({ key: key.trim(), name, tiles: [], status: DashboardStatus.active() }, id);
    dashboard.emit("reporting.dashboard.created", eventId, occurredAt);
    return dashboard;
  }

  /** Rebuilds a persisted dashboard — no events, `version` carried (ADR-0003, G-12). */
  static reconstitute(id: UniqueEntityId, base: { readonly key: string; readonly name: string; readonly status: DashboardStatus; readonly version: number }, extras: { readonly tiles?: readonly DashboardTile[] } = {}): Dashboard {
    return new Dashboard({ key: base.key, name: base.name, tiles: [...(extras.tiles ?? [])], status: base.status }, id, base.version);
  }

  /** Adds a report tile (idempotent by definition ref — a duplicate is a no-op). */
  addTile(tile: DashboardTile, eventId: string, occurredAt: Date): void {
    if (this.props.status.value !== "active") throw new BusinessRuleError("An archived dashboard cannot be changed");
    if (this.props.tiles.some((t) => t.definitionRef === tile.definitionRef)) return;
    this.props.tiles.push(tile);
    this.emit("reporting.dashboard.tile_added", eventId, occurredAt);
  }

  archive(eventId: string, occurredAt: Date): void { this.apply("archived", "reporting.dashboard.archived", eventId, occurredAt); }

  get key(): string { return this.props.key; }
  get name(): string { return this.props.name; }
  get tiles(): readonly DashboardTile[] { return this.props.tiles; }
  get status(): DashboardStatus { return this.props.status; }

  private apply(to: DashboardStatusValue, event: ReportingEventName, eventId: string, occurredAt: Date): void {
    if (!canTransitionDashboard(this.props.status.value, to)) {
      throw new BusinessRuleError(`Dashboard cannot transition from "${this.props.status.value}" to "${to}"`);
    }
    this.props.status = DashboardStatus.from(to);
    this.emit(event, eventId, occurredAt);
  }

  private emit(event: ReportingEventName, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(new ReportingTransitioned({ eventId, aggregateId: this.id, occurredAt }, { aggregateId: this.id.toString(), aggregate: "dashboard", key: this.props.key, event, status: this.props.status.value }));
  }
}
