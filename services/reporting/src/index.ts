export { wireReporting } from "./composition";
export type { ReportingWiringDeps, WiredReporting } from "./composition";
export { ReportingController } from "./interfaces/reporting.controller";
export type { ControllerResponse } from "./interfaces/presenter";
export { ReportDefinition } from "./domain/report-definition";
export { Dashboard } from "./domain/dashboard";
export type { ReportStatusValue, DashboardStatusValue } from "./domain/value-objects/statuses";
export type { ReportDefinitionRepository, DashboardRepository } from "./domain/repositories";
export type { AnalyticsQueryPort } from "./application/ports";
export { PrismaReportDefinitionRepository, PrismaDashboardRepository } from "./infrastructure/prisma-repositories";
/** Canonical integration events Reporting publishes (runtime-verified by `reportingModule`). */
export { REPORTING_PUBLISHED_EVENTS } from "./infrastructure/reporting-event-translator";
