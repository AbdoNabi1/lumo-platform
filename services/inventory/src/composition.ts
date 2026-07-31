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
import { AdjustInventory } from "./application/adjust-inventory.use-case";
import { CheckAvailability } from "./application/check-availability.use-case";
import { CommitReservation } from "./application/commit-reservation.use-case";
import { ListInventoryItems } from "./application/list-inventory-items.use-case";
import { ReceiveStock } from "./application/receive-stock.use-case";
import { ReleaseReservation } from "./application/release-reservation.use-case";
import { ReserveStock } from "./application/reserve-stock.use-case";
import { TransferStock } from "./application/transfer-stock.use-case";
import { DeactivateWarehouse, RegisterWarehouse } from "./application/warehouse.use-cases";
import { InMemoryInventoryItemRepository } from "./infrastructure/in-memory-inventory-item-repository";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { InMemoryWarehouseRepository } from "./infrastructure/in-memory-warehouse-repository";
import { InventoryEventTranslator } from "./infrastructure/inventory-event-translator";
import { InventoryController } from "./interfaces/inventory.controller";
import { WarehouseController } from "./interfaces/warehouse.controller";

export interface InventoryWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface WiredInventory {
  readonly inventory: InventoryController;
  readonly warehouse: WarehouseController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/** Composition root for the Inventory context — wires the slice with in-memory adapters. */
export function wireInventory(deps: InventoryWiringDeps): WiredInventory {
  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new InventoryEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "inventory",
  });
  const context = rootEventContext(deps.idGenerator);

  const items = new InMemoryInventoryItemRepository({ outbox: outboxWriter, context });
  const warehouses = new InMemoryWarehouseRepository({ outbox: outboxWriter, context });
  const unitOfWork = new InMemoryUnitOfWork();

  const controller = new InventoryController({
    receiveStock: new ReceiveStock({
      items,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    reserveStock: new ReserveStock({
      items,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    releaseReservation: new ReleaseReservation({
      items,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    adjustInventory: new AdjustInventory({
      items,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    commitReservation: new CommitReservation({
      items,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    transferStock: new TransferStock({
      items,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    listInventoryItems: new ListInventoryItems({ items }),
    checkAvailability: new CheckAvailability({ items }),
  });

  const warehouseController = new WarehouseController({
    registerWarehouse: new RegisterWarehouse({
      warehouses,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    deactivateWarehouse: new DeactivateWarehouse({
      warehouses,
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
  bus.subscribe("inventory.inventory_item.adjusted.v1", sink);
  bus.subscribe("inventory.warehouse.registered.v1", sink);
  bus.subscribe("inventory.warehouse.deactivated.v1", sink);

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    inventory: controller,
    warehouse: warehouseController,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}
