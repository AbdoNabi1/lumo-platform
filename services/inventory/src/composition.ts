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
import { PrismaInventoryItemRepository } from "./infrastructure/prisma-inventory-item-repository";
import { PrismaWarehouseRepository } from "./infrastructure/prisma-warehouse-repository";
import { InventoryController } from "./interfaces/inventory.controller";
import { WarehouseController } from "./interfaces/warehouse.controller";

export interface InventoryWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Production persistence (Phase 6B / G-39). Present ⇒ Prisma slice; absent ⇒ in-memory. */
  readonly prisma?: Database;
  readonly tenantId?: string;
}

export interface WiredInventory {
  readonly inventory: InventoryController;
  /** Warehouse (stock-location) registry (Sprint 4.3). */
  readonly warehouses: WarehouseController;
  /**
   * The typed, machine-consumable read surface for OTHER contexts (e.g. Checkout) — see
   * `WiredPromotions.queries`'s doc comment for why this is separate from `inventory`.
   */
  readonly queries: { readonly checkAvailability: CheckAvailability };
  /**
   * The typed, machine-consumable command surface for a cross-context orchestrator (the purchase
   * saga) — see `WiredPromotions.queries`'s doc comment for why this is separate from `inventory`.
   */
  readonly activities: {
    readonly reserveStock: ReserveStock;
    readonly releaseReservation: ReleaseReservation;
    readonly commitReservation: CommitReservation;
  };
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/** Composition root for the Inventory context — wires the slice with in-memory adapters. */
export function wireInventory(deps: InventoryWiringDeps): WiredInventory {
  // Production path (Phase 6B / G-39): Prisma repository + unit of work + tx-scoped outbox.
  if (deps.prisma !== undefined) {
    const tenantId = deps.tenantId;
    if (tenantId === undefined) {
      throw new Error("wireInventory: tenantId is required when prisma is provided (ADR-0008).");
    }
    const outbox = new OutboxWriter({
      store: new PrismaOutboxStore(deps.prisma),
      translator: new InventoryEventTranslator(),
      serializer: deps.serializer,
      clock: deps.clock,
      producer: "inventory",
    });
    const context = rootEventContext(deps.idGenerator, tenantId);
    const items = new PrismaInventoryItemRepository({
      prisma: deps.prisma,
      outbox,
      context,
      tenantId,
    });
    const unitOfWork = new PrismaUnitOfWork(deps.prisma);
    const reserveStock = new ReserveStock({
      items,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    });
    const releaseReservation = new ReleaseReservation({
      items,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    });
    const commitReservation = new CommitReservation({
      items,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    });
    const controller = new InventoryController({
      receiveStock: new ReceiveStock({
        items,
        unitOfWork,
        idGenerator: deps.idGenerator,
        clock: deps.clock,
      }),
      reserveStock,
      releaseReservation,
      commitReservation,
      adjustInventory: new AdjustInventory({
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
    });
    const warehouses = new PrismaWarehouseRepository({
      prisma: deps.prisma,
      outbox,
      context,
      tenantId,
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
    return {
      inventory: controller,
      warehouses: warehouseController,
      queries: { checkAvailability: new CheckAvailability({ items }) },
      activities: { reserveStock, releaseReservation, commitReservation },
      drainOutbox: async () => 0,
      deliveredEventTypes: [],
    };
  }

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

  const reserveStock = new ReserveStock({
    items,
    unitOfWork,
    idGenerator: deps.idGenerator,
    clock: deps.clock,
  });
  const releaseReservation = new ReleaseReservation({
    items,
    unitOfWork,
    idGenerator: deps.idGenerator,
    clock: deps.clock,
  });
  const commitReservation = new CommitReservation({
    items,
    unitOfWork,
    idGenerator: deps.idGenerator,
    clock: deps.clock,
  });
  const controller = new InventoryController({
    receiveStock: new ReceiveStock({
      items,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    reserveStock,
    releaseReservation,
    commitReservation,
    adjustInventory: new AdjustInventory({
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
    warehouses: warehouseController,
    queries: { checkAvailability: new CheckAvailability({ items }) },
    activities: { reserveStock, releaseReservation, commitReservation },
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}
