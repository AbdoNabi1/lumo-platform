import {
  AggregateRoot,
  BusinessRuleError,
  ValidationError,
  type UniqueEntityId,
} from "@platform/domain";
import { err, ok, type Result } from "@platform/types";
import { OrganizationCreated } from "./events/organization-created.event";
import type { OrganizationSlug } from "./value-objects/organization-slug";

/** Lifecycle of an organization. `archived` is terminal (no hard delete — audit + referential integrity). */
export type OrganizationStatus = "active" | "archived";

interface OrganizationProps {
  name: string;
  readonly slug: OrganizationSlug;
  status: OrganizationStatus;
  readonly tenantId: string;
}

/**
 * An **organization** — a workspace/company that users belong to within a tenant. Identity owns the
 * organization's identity (name, slug, status) and its membership graph; `tenantId` is a bare reference
 * (tenancy is ADR-0008). Raises `identity.organization.created`.
 */
export class Organization extends AggregateRoot<OrganizationProps> {
  static create(
    id: UniqueEntityId,
    name: string,
    slug: OrganizationSlug,
    tenantId: string,
    eventId: string,
    occurredAt: Date,
  ): Result<Organization, ValidationError> {
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      return err(
        new ValidationError("Invalid organization", [{ field: "name", message: "must not be empty" }]),
      );
    }
    if (tenantId.trim().length === 0) {
      return err(
        new ValidationError("Invalid organization", [
          { field: "tenantId", message: "must not be empty" },
        ]),
      );
    }
    const org = new Organization({ name: trimmed, slug, status: "active", tenantId }, id);
    org.addDomainEvent(
      new OrganizationCreated(
        { eventId, aggregateId: org.id, occurredAt },
        { name: trimmed, slug: slug.value, tenantId },
      ),
    );
    return ok(org);
  }

  /** Rebuilds a persisted organization — no events raised, `version` carried (G-12). */
  static reconstitute(
    id: UniqueEntityId,
    name: string,
    slug: OrganizationSlug,
    status: OrganizationStatus,
    tenantId: string,
    version: number,
  ): Organization {
    return new Organization({ name, slug, status, tenantId }, id, version);
  }

  rename(name: string): Result<void, ValidationError> {
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      return err(
        new ValidationError("Invalid organization", [{ field: "name", message: "must not be empty" }]),
      );
    }
    this.props.name = trimmed;
    return ok(undefined);
  }

  archive(): Result<void, BusinessRuleError> {
    if (this.props.status === "archived") {
      return err(new BusinessRuleError("Organization is already archived"));
    }
    this.props.status = "archived";
    return ok(undefined);
  }

  get name(): string {
    return this.props.name;
  }

  get slug(): OrganizationSlug {
    return this.props.slug;
  }

  get status(): OrganizationStatus {
    return this.props.status;
  }

  get tenantId(): string {
    return this.props.tenantId;
  }
}
