import type {
  AddTile,
  AddTileInput,
  AdvanceReport,
  AdvanceReportInput,
  CreateDashboard,
  CreateDashboardInput,
  CreateReport,
  CreateReportInput,
  GenerateReport,
  GenerateReportInput,
  ScheduleReport,
  ScheduleReportInput,
} from "../application/reporting.use-cases";
import { type ControllerResponse, present } from "./presenter";

export interface ReportingControllerDeps {
  readonly createReport: CreateReport;
  readonly advanceReport: AdvanceReport;
  readonly scheduleReport: ScheduleReport;
  readonly generateReport: GenerateReport;
  readonly createDashboard: CreateDashboard;
  readonly addTile: AddTile;
}

/** Framework-agnostic interface boundary for reporting use-cases (no HTTP server). */
export class ReportingController {
  private readonly deps: ReportingControllerDeps;

  constructor(deps: ReportingControllerDeps) {
    this.deps = deps;
  }

  async createReport(input: CreateReportInput): Promise<ControllerResponse> {
    return present(await this.deps.createReport.execute(input), 201);
  }
  async advanceReport(input: AdvanceReportInput): Promise<ControllerResponse> {
    return present(await this.deps.advanceReport.execute(input), 200);
  }
  async scheduleReport(input: ScheduleReportInput): Promise<ControllerResponse> {
    return present(await this.deps.scheduleReport.execute(input), 200);
  }
  async generateReport(input: GenerateReportInput): Promise<ControllerResponse> {
    return present(await this.deps.generateReport.execute(input), 200);
  }
  async createDashboard(input: CreateDashboardInput): Promise<ControllerResponse> {
    return present(await this.deps.createDashboard.execute(input), 201);
  }
  async addTile(input: AddTileInput): Promise<ControllerResponse> {
    return present(await this.deps.addTile.execute(input), 200);
  }
}
