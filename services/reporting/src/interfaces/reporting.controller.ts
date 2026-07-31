import type {
  AdvanceDashboard,
  AdvanceDashboardInput,
  AdvanceReportDefinition,
  AdvanceReportDefinitionInput,
  CreateDashboard,
  CreateDashboardInput,
  CreateReportDefinition,
  CreateReportDefinitionInput,
  GenerateReport,
  GenerateReportInput,
} from "../application/reporting.use-cases";
import { type ControllerResponse, present } from "./presenter";

export interface ReportingControllerDeps {
  readonly createReportDefinition: CreateReportDefinition;
  readonly advanceReportDefinition: AdvanceReportDefinition;
  readonly generateReport: GenerateReport;
  readonly createDashboard: CreateDashboard;
  readonly advanceDashboard: AdvanceDashboard;
}

/** Framework-agnostic interface boundary for reporting use-cases (no HTTP server). */
export class ReportingController {
  private readonly deps: ReportingControllerDeps;

  constructor(deps: ReportingControllerDeps) {
    this.deps = deps;
  }

  async createReportDefinition(input: CreateReportDefinitionInput): Promise<ControllerResponse> {
    return present(await this.deps.createReportDefinition.execute(input), 201);
  }

  async advanceReportDefinition(input: AdvanceReportDefinitionInput): Promise<ControllerResponse> {
    return present(await this.deps.advanceReportDefinition.execute(input), 200);
  }

  async generateReport(input: GenerateReportInput): Promise<ControllerResponse> {
    return present(await this.deps.generateReport.execute(input), 200);
  }

  async createDashboard(input: CreateDashboardInput): Promise<ControllerResponse> {
    return present(await this.deps.createDashboard.execute(input), 201);
  }

  async advanceDashboard(input: AdvanceDashboardInput): Promise<ControllerResponse> {
    return present(await this.deps.advanceDashboard.execute(input), 200);
  }
}
