import type {
  AdvanceTenant,
  AdvanceTenantInput,
  ArchiveWorkspace,
  ArchiveWorkspaceInput,
  ConfigureWorkspace,
  ConfigureWorkspaceInput,
  CreateWorkspace,
  CreateWorkspaceInput,
  LinkSubscription,
  LinkSubscriptionInput,
  RebrandTenant,
  RebrandTenantInput,
  RegisterTenant,
  RegisterTenantInput,
} from "../application/tenancy.use-cases";
import { type ControllerResponse, present } from "./presenter";

export interface TenancyControllerDeps {
  readonly registerTenant: RegisterTenant;
  readonly advanceTenant: AdvanceTenant;
  readonly rebrandTenant: RebrandTenant;
  readonly linkSubscription: LinkSubscription;
  readonly createWorkspace: CreateWorkspace;
  readonly configureWorkspace: ConfigureWorkspace;
  readonly archiveWorkspace: ArchiveWorkspace;
}

/** Framework-agnostic interface boundary for Tenancy use-cases (no HTTP server). */
export class TenancyController {
  private readonly deps: TenancyControllerDeps;

  constructor(deps: TenancyControllerDeps) {
    this.deps = deps;
  }

  async registerTenant(input: RegisterTenantInput): Promise<ControllerResponse> {
    return present(await this.deps.registerTenant.execute(input), 201);
  }
  async advanceTenant(input: AdvanceTenantInput): Promise<ControllerResponse> {
    return present(await this.deps.advanceTenant.execute(input), 200);
  }
  async rebrandTenant(input: RebrandTenantInput): Promise<ControllerResponse> {
    return present(await this.deps.rebrandTenant.execute(input), 200);
  }
  async linkSubscription(input: LinkSubscriptionInput): Promise<ControllerResponse> {
    return present(await this.deps.linkSubscription.execute(input), 200);
  }
  async createWorkspace(input: CreateWorkspaceInput): Promise<ControllerResponse> {
    return present(await this.deps.createWorkspace.execute(input), 201);
  }
  async configureWorkspace(input: ConfigureWorkspaceInput): Promise<ControllerResponse> {
    return present(await this.deps.configureWorkspace.execute(input), 200);
  }
  async archiveWorkspace(input: ArchiveWorkspaceInput): Promise<ControllerResponse> {
    return present(await this.deps.archiveWorkspace.execute(input), 200);
  }
}
