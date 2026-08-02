import type { Clock, IdGenerator } from "@platform/contracts";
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
import {
  ActivateTenant,
  ArchiveWorkspace,
  CancelTenant,
  ConfigureWorkspace,
  CreateTenant,
  CreateWorkspace,
  RebrandTenant,
  SuspendTenant,
} from "./application/tenancy.use-cases";
import {
  InMemoryTenantRepository,
  InMemoryWorkspaceRepository,
} from "./infrastructure/in-memory-repositories";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import {
  TENANCY_PUBLISHED_EVENTS,
  TenancyEventTranslator,
} from "./infrastructure/tenancy-event-translator";
import { TenancyController } from "./interfaces/tenancy.controller";

export interface TenancyWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface WiredTenancy {
  readonly tenancy: TenancyController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/** Composition root for the Tenancy context — wires the slice with in-memory adapters. */
export function wireTenancy(deps: TenancyWiringDeps): WiredTenancy {
  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new TenancyEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "tenancy",
  });
  const context = rootEventContext(deps.idGenerator);

  const tenants = new InMemoryTenantRepository({ outbox: outboxWriter, context });
  const workspaces = new InMemoryWorkspaceRepository({ outbox: outboxWriter, context });
  const unitOfWork = new InMemoryUnitOfWork();
  const tenancyDeps = {
    tenants,
    workspaces,
    unitOfWork,
    idGenerator: deps.idGenerator,
    clock: deps.clock,
  };

  const controller = new TenancyController({
    createTenant: new CreateTenant(tenancyDeps),
    activateTenant: new ActivateTenant(tenancyDeps),
    suspendTenant: new SuspendTenant(tenancyDeps),
    cancelTenant: new CancelTenant(tenancyDeps),
    rebrandTenant: new RebrandTenant(tenancyDeps),
    createWorkspace: new CreateWorkspace(tenancyDeps),
    archiveWorkspace: new ArchiveWorkspace(tenancyDeps),
    configureWorkspace: new ConfigureWorkspace(tenancyDeps),
  });

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const eventType of TENANCY_PUBLISHED_EVENTS) {
    bus.subscribe(`${eventType}.v1`, sink);
  }

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    tenancy: controller,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}
