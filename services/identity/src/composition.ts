import type { Clock, IdGenerator } from "@platform/contracts";
import type { EventSerializer } from "@platform/domain-events";
import { PrismaOutboxStore, PrismaUnitOfWork, type Database } from "@platform/db";
import {
  InMemoryEventBus,
  InMemoryEventPublisher,
  InMemoryOutboxStore,
  OutboxRelay,
  OutboxWriter,
  rootEventContext,
  type EventContext,
  type Subscriber,
} from "@platform/messaging";
import { AddAddress } from "./application/add-address.use-case";
import { ChangeConsent } from "./application/change-consent.use-case";
import { RegisterCustomer } from "./application/register-customer.use-case";
import { AddMembership, ChangeMembershipRole } from "./application/membership.use-cases";
import { ArchiveOrganization, CreateOrganization } from "./application/organization.use-cases";
import { CreateUser, DeactivateUser, RenameUser } from "./application/user.use-cases";
import { IdentityEventTranslator } from "./infrastructure/identity-event-translator";
import { InMemoryCustomerRepository } from "./infrastructure/in-memory-customer-repository";
import {
  InMemoryMembershipRepository,
  InMemoryOrganizationRepository,
  InMemoryUserRepository,
} from "./infrastructure/in-memory-access-repositories";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { PrismaCustomerRepository } from "./infrastructure/prisma-customer-repository";
import {
  PrismaMembershipRepository,
  PrismaOrganizationRepository,
  PrismaUserRepository,
} from "./infrastructure/prisma-access-repositories";
import { AccessController } from "./interfaces/access.controller";
import { CustomerController } from "./interfaces/customer.controller";
import type {
  MembershipRepository,
  OrganizationRepository,
  UserRepository,
} from "./domain/access-repositories";
import type { TransactionalUnitOfWork } from "@platform/repository";

/** Tenant used for the in-memory/dev slice (the Prisma slice requires an explicit `tenantId`). */
const IN_MEMORY_TENANT = "tenant-local";

export interface IdentityWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Production persistence (Phase 6B / G-39). Present ⇒ Prisma slice; absent ⇒ in-memory. */
  readonly prisma?: Database;
  readonly tenantId?: string;
}

export interface WiredIdentity {
  readonly customers: CustomerController;
  /** Access identity (Sprint 4.1): users, organizations, memberships. */
  readonly access: AccessController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

interface AccessDeps {
  readonly users: UserRepository;
  readonly organizations: OrganizationRepository;
  readonly memberships: MembershipRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly tenantId: string;
}

/** Builds the access controller from repositories + shared clock/id (no persistence detail leaks). */
function buildAccessController(
  deps: IdentityWiringDeps,
  access: AccessDeps,
): AccessController {
  const shared = {
    unitOfWork: access.unitOfWork,
    idGenerator: deps.idGenerator,
    clock: deps.clock,
    tenantId: access.tenantId,
  };
  return new AccessController({
    createUser: new CreateUser({ users: access.users, ...shared }),
    renameUser: new RenameUser({ users: access.users, ...shared }),
    deactivateUser: new DeactivateUser({ users: access.users, ...shared }),
    createOrganization: new CreateOrganization({ organizations: access.organizations, ...shared }),
    archiveOrganization: new ArchiveOrganization({ organizations: access.organizations, ...shared }),
    addMembership: new AddMembership({
      memberships: access.memberships,
      users: access.users,
      organizations: access.organizations,
      ...shared,
    }),
    changeMembershipRole: new ChangeMembershipRole({
      memberships: access.memberships,
      unitOfWork: access.unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
  });
}

/** Composition root for the Identity context. Prisma slice when `prisma` is present; else in-memory. */
export function wireIdentity(deps: IdentityWiringDeps): WiredIdentity {
  // Production path (Phase 6B / G-39): Prisma repositories + unit of work + tx-scoped outbox.
  if (deps.prisma !== undefined) {
    const tenantId = deps.tenantId;
    if (tenantId === undefined) {
      throw new Error("wireIdentity: tenantId is required when prisma is provided (ADR-0008).");
    }
    const outbox = new OutboxWriter({
      store: new PrismaOutboxStore(deps.prisma),
      translator: new IdentityEventTranslator(),
      serializer: deps.serializer,
      clock: deps.clock,
      producer: "identity",
    });
    const context = rootEventContext(deps.idGenerator, tenantId);
    const repoDeps = { prisma: deps.prisma, outbox, context, tenantId };
    const customers = new PrismaCustomerRepository(repoDeps);
    const unitOfWork = new PrismaUnitOfWork(deps.prisma);
    return {
      customers: new CustomerController({
        registerCustomer: new RegisterCustomer({
          customers,
          unitOfWork,
          idGenerator: deps.idGenerator,
          clock: deps.clock,
        }),
        addAddress: new AddAddress({ customers, unitOfWork, idGenerator: deps.idGenerator }),
        changeConsent: new ChangeConsent({
          customers,
          unitOfWork,
          idGenerator: deps.idGenerator,
          clock: deps.clock,
        }),
      }),
      access: buildAccessController(deps, {
        users: new PrismaUserRepository(repoDeps),
        organizations: new PrismaOrganizationRepository(repoDeps),
        memberships: new PrismaMembershipRepository(repoDeps),
        unitOfWork,
        tenantId,
      }),
      drainOutbox: async () => 0,
      deliveredEventTypes: [],
    };
  }

  // In-memory / dev slice: one outbox + relay, all events delivered through the local bus.
  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new IdentityEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "identity",
  });
  const context: EventContext = rootEventContext(deps.idGenerator);
  const accessRepoDeps = { outbox: outboxWriter, context };
  const customers = new InMemoryCustomerRepository(accessRepoDeps);
  const unitOfWork = new InMemoryUnitOfWork();

  const controller = new CustomerController({
    registerCustomer: new RegisterCustomer({
      customers,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    addAddress: new AddAddress({ customers, unitOfWork, idGenerator: deps.idGenerator }),
    changeConsent: new ChangeConsent({
      customers,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
  });

  const access = buildAccessController(deps, {
    users: new InMemoryUserRepository(accessRepoDeps),
    organizations: new InMemoryOrganizationRepository(accessRepoDeps),
    memberships: new InMemoryMembershipRepository(accessRepoDeps),
    unitOfWork,
    tenantId: deps.tenantId ?? IN_MEMORY_TENANT,
  });

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const type of [
    "identity.customer.registered.v1",
    "identity.customer.consent_changed.v1",
    "identity.user.created.v1",
    "identity.user.updated.v1",
    "identity.user.deactivated.v1",
    "identity.organization.created.v1",
    "identity.membership.created.v1",
    "identity.membership.role_changed.v1",
  ]) {
    bus.subscribe(type, sink);
  }

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    customers: controller,
    access,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}
