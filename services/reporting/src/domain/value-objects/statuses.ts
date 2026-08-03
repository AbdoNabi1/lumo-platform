import { ValueObject } from "@platform/domain";

/** The saved-report-definition lifecycle. */
export type ReportStatusValue = "draft" | "active" | "archived";

const REPORT_TRANSITIONS: Readonly<Record<ReportStatusValue, readonly ReportStatusValue[]>> = {
  draft: ["active", "archived"],
  active: ["archived"],
  archived: [],
};

export function canTransitionReport(from: ReportStatusValue, to: ReportStatusValue): boolean {
  return REPORT_TRANSITIONS[from].includes(to);
}

/** The dashboard lifecycle. */
export type DashboardStatusValue = "active" | "archived";

const DASHBOARD_TRANSITIONS: Readonly<Record<DashboardStatusValue, readonly DashboardStatusValue[]>> = {
  active: ["archived"],
  archived: [],
};

export function canTransitionDashboard(from: DashboardStatusValue, to: DashboardStatusValue): boolean {
  return DASHBOARD_TRANSITIONS[from].includes(to);
}

interface ReportStatusProps {
  readonly value: ReportStatusValue;
}

/** The lifecycle state of a report definition. */
export class ReportStatus extends ValueObject<ReportStatusProps> {
  static draft(): ReportStatus {
    return new ReportStatus({ value: "draft" });
  }
  static from(value: ReportStatusValue): ReportStatus {
    return new ReportStatus({ value });
  }
  get value(): ReportStatusValue {
    return this.props.value;
  }
}

interface DashboardStatusProps {
  readonly value: DashboardStatusValue;
}

/** The lifecycle state of a dashboard. */
export class DashboardStatus extends ValueObject<DashboardStatusProps> {
  static active(): DashboardStatus {
    return new DashboardStatus({ value: "active" });
  }
  static from(value: DashboardStatusValue): DashboardStatus {
    return new DashboardStatus({ value });
  }
  get value(): DashboardStatusValue {
    return this.props.value;
  }
}
