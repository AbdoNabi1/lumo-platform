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
import { AddAddress } from "./application/add-address.use-case";
import { ChangeConsent } from "./application/change-consent.use-case";
import { AddMembership, ChangeMembershipRole } from "./application/membership.use-cases";
import { ArchiveOrganization, CreateOrganization } from "./application/organization.use-cases";
import { RegisterCustomer } from "./application/register-customer.use-case";
import { CreateUser, DeactivateUser, RenameUser } from "./application/user.use-cases";
import { IdentityEventTranslator } from "./infrastructure/identity-event-translator";
import {
  InMemoryMembershipRepository,
  InMemoryOrganizationRepository,
  InMemoryUserRepository,
} from "./infrastructure/in-memory-access-repositories";
import { InMemoryCustomerRepository } from "./infrastructure/in-memory-customer-repository";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { AccessController } from "./interfaces/access.controller";
import { CustomerController } from "./interfaces/customer.controller";

export interface IdentityWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface WiredIdentity {
  readonly customers: CustomerController;
  /** Users/Organizations/Memberships (Sprint 4.1, Option A) — additive to the Customer vertical. */
  readonly access: AccessController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/** Composition root for the Identity context — wires the slice with in-memory adapters. */
export function wireIdentity(deps: IdentityWiringDeps): WiredIdentity {
  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new IdentityEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "identity",
  });
  const context = rootEventContext(deps.idGenerator);

  const customers = new InMemoryCustomerRepository({ outbox: outboxWriter, context });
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

  const users = new InMemoryUserRepository({ outbox: outboxWriter, context });
  const organizations = new InMemoryOrganizationRepository({ outbox: outboxWriter, context });
  const memberships = new InMemoryMembershipRepository({ outbox: outboxWriter, context });

  const access = new AccessController({
    createUser: new CreateUser({
      users,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    renameUser: new RenameUser({
      users,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    deactivateUser: new DeactivateUser({
      users,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    createOrganization: new CreateOrganization({
      organizations,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    archiveOrganization: new ArchiveOrganization({
      organizations,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    addMembership: new AddMembership({
      memberships,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    changeMembershipRole: new ChangeMembershipRole({
      memberships,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
  });

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  bus.subscribe("identity.customer.registered.v1", sink);
  bus.subscribe("identity.customer.consent_changed.v1", sink);
  bus.subscribe("identity.user.created.v1", sink);
  bus.subscribe("identity.user.updated.v1", sink);
  bus.subscribe("identity.user.deactivated.v1", sink);
  bus.subscribe("identity.organization.created.v1", sink);
  bus.subscribe("identity.membership.created.v1", sink);
  bus.subscribe("identity.membership.role_changed.v1", sink);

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
