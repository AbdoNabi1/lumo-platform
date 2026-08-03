import type { Clock, IdGenerator } from "@platform/contracts";
import { PrismaOutboxStore, PrismaUnitOfWork, type Database } from "@platform/db";
import type { EventSerializer } from "@platform/domain-events";
import {
  InMemoryEventBus,
  InMemoryEventPublisher,
  InMemoryOutboxStore,
  OutboxRelay,
  OutboxWriter,
  rootEventContext,
  type Subscriber,
} from "@platform/messaging";
import type { TransactionalUnitOfWork } from "@platform/repository";
import {
  AdvanceTenant,
  ArchiveWorkspace,
  ConfigureWorkspace,
  CreateWorkspace,
  LinkSubscription,
  RebrandTenant,
  RegisterTenant,
  type TenancyDeps,
} from "./application/tenancy.use-cases";
import type { TenantRepository, WorkspaceRepository } from "./domain/repositories";
import { InMemoryTenantRepository, InMemoryWorkspaceRepository } from "./infrastructure/in-memory-repositories";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { PrismaTenantRepository, PrismaWorkspaceRepository } from "./infrastructure/prisma-repositories";
import { TenancyEventTranslator, TENANCY_PUBLISHED_EVENTS } from "./infrastructure/tenancy-event-translator";
import { TenancyController } from "./interfaces/tenancy.controller";

export interface TenancyWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Production persistence (Phase 6 / G-39). Present ⇒ Prisma slice; absent ⇒ in-memory. */
  readonly prisma?: Database;
  readonly tenantId?: string;
}

export interface WiredTenancy {
  readonly tenancy: TenancyController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

function buildController(tenants: TenantRepository, workspaces: WorkspaceRepository, unitOfWork: TransactionalUnitOfWork<unknown>, deps: TenancyWiringDeps): TenancyController {
  const base: TenancyDeps = { tenants, workspaces, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock };
  return new TenancyController({
    registerTenant: new RegisterTenant(base),
    advanceTenant: new AdvanceTenant(base),
    rebrandTenant: new RebrandTenant(base),
    linkSubscription: new LinkSubscription(base),
    createWorkspace: new CreateWorkspace(base),
    configureWorkspace: new ConfigureWorkspace(base),
    archiveWorkspace: new ArchiveWorkspace(base),
  });
}

/** Composition root for the Tenancy context. Prisma slice when `prisma` is present; else in-memory. */
export function wireTenancy(deps: TenancyWiringDeps): WiredTenancy {
  if (deps.prisma !== undefined) {
    const tenantId = deps.tenantId;
    if (tenantId === undefined) throw new Error("wireTenancy: tenantId is required when prisma is provided (ADR-0008).");
    const outbox = new OutboxWriter({ store: new PrismaOutboxStore(deps.prisma), translator: new TenancyEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "tenancy" });
    const context = rootEventContext(deps.idGenerator, tenantId);
    const tenants = new PrismaTenantRepository({ prisma: deps.prisma, outbox, context, tenantId });
    const workspaces = new PrismaWorkspaceRepository({ prisma: deps.prisma, outbox, context, tenantId });
    return { tenancy: buildController(tenants, workspaces, new PrismaUnitOfWork(deps.prisma), deps), drainOutbox: async () => 0, deliveredEventTypes: [] };
  }

  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({ store: outboxStore, translator: new TenancyEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "tenancy" });
  const context = rootEventContext(deps.idGenerator);
  const tenants = new InMemoryTenantRepository({ outbox: outboxWriter, context });
  const workspaces = new InMemoryWorkspaceRepository({ outbox: outboxWriter, context });
  const controller = buildController(tenants, workspaces, new InMemoryUnitOfWork(), deps);

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const type of TENANCY_PUBLISHED_EVENTS) bus.subscribe(`${type}.v1`, sink);
  const relay = new OutboxRelay({ store: outboxStore, publisher: new InMemoryEventPublisher(bus), clock: deps.clock });

  return { tenancy: controller, drainOutbox: () => relay.drainOnce(), deliveredEventTypes: delivered };
}
