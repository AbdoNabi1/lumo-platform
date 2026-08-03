import type { Membership } from "./membership";
import type { Organization } from "./organization";
import type { User } from "./user";

/**
 * Persistence ports for the access identity (User / Organization / Membership). Implemented in
 * infrastructure. The optional `tx` scopes a call to the caller's transaction (ADR-0003). Uniqueness
 * lookups (`findByEmail`, `findBySlug`, `findByUserAndOrganization`) let a use case reject duplicates
 * before writing; the `(tenant_id, …)` unique index is the real arbiter in the Prisma adapter.
 */
export interface UserRepository {
  save(user: User, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<User | null>;
  /** Looks up a user by email within the tenant (the natural key) — enforces uniqueness. */
  findByEmail(email: string, tx?: unknown): Promise<User | null>;
}

export interface OrganizationRepository {
  save(organization: Organization, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<Organization | null>;
  /** Looks up an organization by slug within the tenant — enforces uniqueness. */
  findBySlug(slug: string, tx?: unknown): Promise<Organization | null>;
}

export interface MembershipRepository {
  save(membership: Membership, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<Membership | null>;
  /** Looks up the membership edge for a (user, organization) pair — enforces one membership per pair. */
  findByUserAndOrganization(
    userId: string,
    organizationId: string,
    tx?: unknown,
  ): Promise<Membership | null>;
}
