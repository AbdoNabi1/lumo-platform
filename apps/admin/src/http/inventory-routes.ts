import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const receiveBody = z.object({
  productId: z.string().min(1),
  warehouseId: z.string().min(1),
  quantity: z.number().int().positive(),
});
const adjustBody = z.object({
  productId: z.string().min(1),
  warehouseId: z.string().min(1),
  onHand: z.number().int().nonnegative(),
});
const reserveBody = z.object({
  productId: z.string().min(1),
  warehouseId: z.string().min(1),
  quantity: z.number().int().positive(),
  reference: z.string().min(1),
});
const releaseBody = z.object({
  productId: z.string().min(1),
  warehouseId: z.string().min(1),
  reservationId: z.string().min(1),
});
const transferBody = z.object({
  productId: z.string().min(1),
  fromWarehouseId: z.string().min(1),
  toWarehouseId: z.string().min(1),
  quantity: z.number().int().positive(),
});
const registerWarehouseBody = z.object({ code: z.string().min(1), name: z.string().min(1) });
const warehouseIdParams = z.object({ warehouseId: z.string().min(1) });
const listInventoryQuery = z.object({
  first: z.coerce.number().int().positive().optional(),
  after: z.string().optional(),
  last: z.coerce.number().int().positive().optional(),
  before: z.string().optional(),
});

/**
 * The v1 admin HTTP surface for Inventory (Sprint 4.3): stock operations + the warehouse registry.
 * Pure delegation to the inventory facade — zod validates the boundary, the facade authorizes + audits
 * (AdminGuard), Inventory owns all stock math + presentation. No Catalog/Pricing/Checkout logic here.
 */
export function inventoryRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "POST",
      path: "/inventory/receive",
      version: 1,
      permission: "inventory:receive",
      idempotent: true,
      summary: "Receive stock into a warehouse",
      schema: { body: receiveBody },
      handle: ({ body, context }) => admin.inventory.receiveStock(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/inventory/adjust",
      version: 1,
      permission: "inventory:adjust",
      summary: "Adjust on-hand stock to a corrected count",
      schema: { body: adjustBody },
      handle: ({ body, context }) => admin.inventory.adjustStock(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/inventory/reserve",
      version: 1,
      permission: "inventory:reserve",
      idempotent: true,
      summary: "Reserve available stock for an order/cart",
      schema: { body: reserveBody },
      handle: ({ body, context }) => admin.inventory.reserveStock(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/inventory/release",
      version: 1,
      permission: "inventory:release",
      summary: "Release a held reservation",
      schema: { body: releaseBody },
      handle: ({ body, context }) => admin.inventory.releaseReservation(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/inventory/commit",
      version: 1,
      permission: "inventory:commit",
      idempotent: true,
      summary: "Commit a reservation (stock leaves the warehouse)",
      schema: { body: releaseBody },
      handle: ({ body, context }) => admin.inventory.commitReservation(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/inventory/transfer",
      version: 1,
      permission: "inventory:transfer",
      idempotent: true,
      summary: "Transfer available stock between warehouses",
      schema: { body: transferBody },
      handle: ({ body, context }) => admin.inventory.transferStock(context.principal, body),
    }),
    defineRoute({
      method: "GET",
      path: "/inventory",
      version: 1,
      permission: "inventory:read",
      summary: "List inventory items (cursor pagination)",
      schema: { querystring: listInventoryQuery },
      handle: ({ query, context }) => admin.inventory.listInventory(context.principal, { page: query }),
    }),
    defineRoute({
      method: "POST",
      path: "/warehouses",
      version: 1,
      permission: "warehouses:create",
      idempotent: true,
      summary: "Register a warehouse (stock location)",
      schema: { body: registerWarehouseBody },
      handle: ({ body, context }) => admin.inventory.registerWarehouse(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/warehouses/:warehouseId/deactivate",
      version: 1,
      permission: "warehouses:deactivate",
      idempotent: true,
      summary: "Deactivate a warehouse",
      schema: { params: warehouseIdParams },
      handle: ({ params, context }) =>
        admin.inventory.deactivateWarehouse(context.principal, {
          warehouseId: params.warehouseId,
        }),
    }),
  ] as readonly RouteDefinition[];
}
