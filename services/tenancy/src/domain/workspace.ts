import { AggregateRoot, BusinessRuleError, type UniqueEntityId } from "@platform/domain";
import { TenancyChanged, type TenancyEventName } from "./events/tenancy-changed.event";
import { WorkspaceConfig, type WorkspaceConfigProps } from "./value-objects/workspace-config";

/** A workspace environment within a tenant (distinct from the `tenantId` billing/isolation boundary). */
export type WorkspaceEnv = "production" | "staging" | "development";
export type WorkspaceStatus = "active" | "archived";

interface WorkspaceProps {
  readonly key: string;
  readonly tenantRef: string;
  name: string;
  readonly env: WorkspaceEnv;
  status: WorkspaceStatus;
  config: WorkspaceConfig;
}

/** A workspace — an isolated working environment within a tenant (production/staging/development). */
export class Workspace extends AggregateRoot<WorkspaceProps> {
  static create(id: UniqueEntityId, input: { readonly key: string; readonly tenantRef: string; readonly name: string; readonly env: WorkspaceEnv }, eventId: string, occurredAt: Date): Workspace {
    if (input.key.trim().length === 0) throw new BusinessRuleError("A workspace needs a key");
    if (input.tenantRef.trim().length === 0) throw new BusinessRuleError("A workspace needs a tenant");
    if (input.name.trim().length === 0) throw new BusinessRuleError("A workspace needs a name");
    const workspace = new Workspace({ key: input.key.trim(), tenantRef: input.tenantRef.trim(), name: input.name.trim(), env: input.env, status: "active", config: WorkspaceConfig.empty() }, id);
    workspace.emit("tenancy.workspace.created", eventId, occurredAt);
    return workspace;
  }

  static reconstitute(id: UniqueEntityId, base: { readonly key: string; readonly tenantRef: string; readonly name: string; readonly env: WorkspaceEnv; readonly status: WorkspaceStatus; readonly version: number }, extras: { readonly config?: WorkspaceConfig } = {}): Workspace {
    return new Workspace({ key: base.key, tenantRef: base.tenantRef, name: base.name, env: base.env, status: base.status, config: extras.config ?? WorkspaceConfig.empty() }, id, base.version);
  }

  /** Sets the workspace's white-label/storefront configuration (patch semantics — unspecified fields kept). */
  configure(patch: Partial<WorkspaceConfigProps>, eventId: string, occurredAt: Date): void {
    if (this.props.status === "archived") throw new BusinessRuleError("An archived workspace cannot be configured");
    this.props.config = this.props.config.patch(patch);
    this.emit("tenancy.workspace.configured", eventId, occurredAt);
  }

  archive(eventId: string, occurredAt: Date): void {
    if (this.props.status === "archived") throw new BusinessRuleError("Workspace is already archived");
    this.props.status = "archived";
    this.emit("tenancy.workspace.archived", eventId, occurredAt);
  }

  get key(): string { return this.props.key; }
  get tenantRef(): string { return this.props.tenantRef; }
  get name(): string { return this.props.name; }
  get env(): WorkspaceEnv { return this.props.env; }
  get status(): WorkspaceStatus { return this.props.status; }
  get config(): WorkspaceConfig { return this.props.config; }

  private emit(event: TenancyEventName, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(new TenancyChanged({ eventId, aggregateId: this.id, occurredAt }, { aggregateId: this.id.toString(), aggregate: "workspace", key: this.props.key, event, status: this.props.status }));
  }
}
