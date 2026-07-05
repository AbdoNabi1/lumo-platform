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
import { RegisterCustomer } from "./application/register-customer.use-case";
import { IdentityEventTranslator } from "./infrastructure/identity-event-translator";
import { InMemoryCustomerRepository } from "./infrastructure/in-memory-customer-repository";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { CustomerController } from "./interfaces/customer.controller";

export interface IdentityWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface WiredIdentity {
  readonly customers: CustomerController;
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

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  bus.subscribe("identity.customer.registered.v1", sink);
  bus.subscribe("identity.customer.consent_changed.v1", sink);

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    customers: controller,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}
