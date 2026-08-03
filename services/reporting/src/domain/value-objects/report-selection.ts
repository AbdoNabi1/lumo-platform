import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

interface AnalyticsMetricProps {
  /** A ref into the semantic analytics catalog (@platform/analytics owns the canonical metric definition). */
  readonly metricRef: string;
  readonly label?: string;
  /** Optional report-scoped custom-metric expression (a derived metric for this report only). */
  readonly expression?: string;
}

/**
 * A metric SELECTED in a report — a reference to the semantic catalog (Analytics owns the definition, D-064) or
 * a report-scoped custom expression. Reporting never redefines the canonical metric.
 */
export class AnalyticsMetric extends ValueObject<AnalyticsMetricProps> {
  static create(metricRef: string, extras: { readonly label?: string; readonly expression?: string } = {}): Result<AnalyticsMetric, ValidationError> {
    if (metricRef.trim().length === 0) return err(new ValidationError("Invalid metric", [{ field: "metricRef", message: "required" }]));
    return ok(new AnalyticsMetric({ metricRef, ...(extras.label !== undefined ? { label: extras.label } : {}), ...(extras.expression !== undefined ? { expression: extras.expression } : {}) }));
  }

  static from(props: AnalyticsMetricProps): AnalyticsMetric {
    return new AnalyticsMetric(props);
  }

  get metricRef(): string { return this.props.metricRef; }
  get label(): string | undefined { return this.props.label; }
  get expression(): string | undefined { return this.props.expression; }
}

interface AnalyticsDimensionProps {
  /** A ref into the semantic analytics catalog (Analytics owns the canonical dimension). */
  readonly dimensionRef: string;
  readonly label?: string;
}

/** A dimension SELECTED in a report — a reference to the semantic catalog (Analytics owns the definition). */
export class AnalyticsDimension extends ValueObject<AnalyticsDimensionProps> {
  static create(dimensionRef: string, label?: string): Result<AnalyticsDimension, ValidationError> {
    if (dimensionRef.trim().length === 0) return err(new ValidationError("Invalid dimension", [{ field: "dimensionRef", message: "required" }]));
    return ok(new AnalyticsDimension({ dimensionRef, ...(label !== undefined ? { label } : {}) }));
  }

  static from(props: AnalyticsDimensionProps): AnalyticsDimension {
    return new AnalyticsDimension(props);
  }

  get dimensionRef(): string { return this.props.dimensionRef; }
  get label(): string | undefined { return this.props.label; }
}
