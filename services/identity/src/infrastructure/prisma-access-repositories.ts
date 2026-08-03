import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import { ConcurrencyError } from "@platform/utils";
import type { Membership } from "../domain/membership";
import type { Organization } from "../domain/organization";
import type { User } from "../domain/user";
import type {
  MembershipRepository,
  OrganizationRepository,
  UserRepository,
} from "../domain/access-repositories";
import { MembershipMapper, OrganizationMapper, UserMapper } from "./access.mappers";

export interface PrismaAccessRepositoryDeps {
  readonly prisma: Database;
  readonly outbox: OutboxWriter<TransactionClient>;
  readonly context: EventContext;
  /** Tenant scope for every query (ADR-0008 §2) — injected by the composition root. */
  readonly tenantId: string;
}

function requireTx(tx: unknown, who: string): TransactionClient {
  if (tx === undefined || tx === null) {
    throw new Error(`${who}.save requires the unit of work's transaction client (ADR-0003).`);
  }
  return tx as TransactionClient;
}

/**
 * Production access repositories on the `identity` schema. Uniqueness is a `(tenant_id, …)` unique
 * index — the database, not a scan, is the arbiter. Optimistic locking + same-transaction outbox per
 * ADR-0003; version starts at 1 on create so the first update routes to the optimistic-lock path.
 */
export class PrismaUserRepository implements UserRepository {
  private readonly deps: PrismaAccessRepositoryDeps;
  constructor(deps: PrismaAccessRepositoryDeps) {
    this.deps = deps;
  }

  async save(user: User, tx?: unknown): Promise<void> {
    const client = requireTx(tx, "PrismaUserRepository");
    const id = user.id.toString();
    if (user.version === 0) {
      await client.user.create({ data: UserMapper.toRow(user) });
    } else {
      const updated = await client.user.updateMany({
        where: { id, tenantId: this.deps.tenantId, version: user.version },
        data: { name: user.name, status: user.status, version: { increment: 1 } },
      });
      if (updated.count === 0) {
        throw new ConcurrencyError(
          `User ${id} was modified concurrently (expected version ${user.version})`,
        );
      }
    }
    await this.deps.outbox.write(user.pullDomainEvents(), this.deps.context, client);
  }

  async findById(id: string, tx?: unknown): Promise<User | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.user.findFirst({ where: { id, tenantId: this.deps.tenantId } });
    return row === null ? null : UserMapper.toDomain(row);
  }

  async findByEmail(email: string, tx?: unknown): Promise<User | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.user.findFirst({ where: { tenantId: this.deps.tenantId, email } });
    return row === null ? null : UserMapper.toDomain(row);
  }
}

export class PrismaOrganizationRepository implements OrganizationRepository {
  private readonly deps: PrismaAccessRepositoryDeps;
  constructor(deps: PrismaAccessRepositoryDeps) {
    this.deps = deps;
  }

  async save(organization: Organization, tx?: unknown): Promise<void> {
    const client = requireTx(tx, "PrismaOrganizationRepository");
    const id = organization.id.toString();
    if (organization.version === 0) {
      await client.organization.create({ data: OrganizationMapper.toRow(organization) });
    } else {
      const updated = await client.organization.updateMany({
        where: { id, tenantId: this.deps.tenantId, version: organization.version },
        data: { name: organization.name, status: organization.status, version: { increment: 1 } },
      });
      if (updated.count === 0) {
        throw new ConcurrencyError(
          `Organization ${id} was modified concurrently (expected version ${organization.version})`,
        );
      }
    }
    await this.deps.outbox.write(organization.pullDomainEvents(), this.deps.context, client);
  }

  async findById(id: string, tx?: unknown): Promise<Organization | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.organization.findFirst({ where: { id, tenantId: this.deps.tenantId } });
    return row === null ? null : OrganizationMapper.toDomain(row);
  }

  async findBySlug(slug: string, tx?: unknown): Promise<Organization | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.organization.findFirst({ where: { tenantId: this.deps.tenantId, slug } });
    return row === null ? null : OrganizationMapper.toDomain(row);
  }
}

export class PrismaMembershipRepository implements MembershipRepository {
  private readonly deps: PrismaAccessRepositoryDeps;
  constructor(deps: PrismaAccessRepositoryDeps) {
    this.deps = deps;
  }

  async save(membership: Membership, tx?: unknown): Promise<void> {
    const client = requireTx(tx, "PrismaMembershipRepository");
    const id = membership.id.toString();
    if (membership.version === 0) {
      await client.membership.create({ data: MembershipMapper.toRow(membership) });
    } else {
      const updated = await client.membership.updateMany({
        where: { id, tenantId: this.deps.tenantId, version: membership.version },
        data: { role: membership.role.value, version: { increment: 1 } },
      });
      if (updated.count === 0) {
        throw new ConcurrencyError(
          `Membership ${id} was modified concurrently (expected version ${membership.version})`,
        );
      }
    }
    await this.deps.outbox.write(membership.pullDomainEvents(), this.deps.context, client);
  }

  async findById(id: string, tx?: unknown): Promise<Membership | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.membership.findFirst({ where: { id, tenantId: this.deps.tenantId } });
    return row === null ? null : MembershipMapper.toDomain(row);
  }

  async findByUserAndOrganization(
    userId: string,
    organizationId: string,
    tx?: unknown,
  ): Promise<Membership | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.membership.findFirst({
      where: { tenantId: this.deps.tenantId, userId, organizationId },
    });
    return row === null ? null : MembershipMapper.toDomain(row);
  }
}
