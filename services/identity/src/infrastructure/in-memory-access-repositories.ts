import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { Membership } from "../domain/membership";
import type { Organization } from "../domain/organization";
import type { User } from "../domain/user";
import type {
  MembershipRepository,
  OrganizationRepository,
  UserRepository,
} from "../domain/access-repositories";

export interface InMemoryAccessRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `UserRepository`. Writes the aggregate's events to the outbox on save. */
export class InMemoryUserRepository implements UserRepository {
  private readonly store = new Map<string, User>();
  private readonly deps: InMemoryAccessRepositoryDeps;
  constructor(deps: InMemoryAccessRepositoryDeps) {
    this.deps = deps;
  }

  async save(user: User, tx?: unknown): Promise<void> {
    this.store.set(user.id.toString(), user);
    await this.deps.outbox.write(user.pullDomainEvents(), this.deps.context, tx);
  }

  async findById(id: string): Promise<User | null> {
    return this.store.get(id) ?? null;
  }

  async findByEmail(email: string): Promise<User | null> {
    for (const user of this.store.values()) {
      if (user.email.value === email) return user;
    }
    return null;
  }
}

/** In-memory `OrganizationRepository`. */
export class InMemoryOrganizationRepository implements OrganizationRepository {
  private readonly store = new Map<string, Organization>();
  private readonly deps: InMemoryAccessRepositoryDeps;
  constructor(deps: InMemoryAccessRepositoryDeps) {
    this.deps = deps;
  }

  async save(organization: Organization, tx?: unknown): Promise<void> {
    this.store.set(organization.id.toString(), organization);
    await this.deps.outbox.write(organization.pullDomainEvents(), this.deps.context, tx);
  }

  async findById(id: string): Promise<Organization | null> {
    return this.store.get(id) ?? null;
  }

  async findBySlug(slug: string): Promise<Organization | null> {
    for (const org of this.store.values()) {
      if (org.slug.value === slug) return org;
    }
    return null;
  }
}

/** In-memory `MembershipRepository`. */
export class InMemoryMembershipRepository implements MembershipRepository {
  private readonly store = new Map<string, Membership>();
  private readonly deps: InMemoryAccessRepositoryDeps;
  constructor(deps: InMemoryAccessRepositoryDeps) {
    this.deps = deps;
  }

  async save(membership: Membership, tx?: unknown): Promise<void> {
    this.store.set(membership.id.toString(), membership);
    await this.deps.outbox.write(membership.pullDomainEvents(), this.deps.context, tx);
  }

  async findById(id: string): Promise<Membership | null> {
    return this.store.get(id) ?? null;
  }

  async findByUserAndOrganization(
    userId: string,
    organizationId: string,
  ): Promise<Membership | null> {
    for (const membership of this.store.values()) {
      if (membership.userId === userId && membership.organizationId === organizationId) {
        return membership;
      }
    }
    return null;
  }
}
