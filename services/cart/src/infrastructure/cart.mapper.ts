import { Money, ProductRef, UniqueEntityId } from "@platform/domain";
import type { Result } from "@platform/types";
import { UnexpectedError } from "@platform/utils";
import { Cart, type CartStatus } from "../domain/cart";
import { CartItem, type CartItemSnapshots } from "../domain/cart-item";
import { Quantity } from "../domain/value-objects/quantity";

export interface CartRow {
  readonly id: string;
  readonly customerRef: string | null;
  readonly sessionRef: string | null;
  readonly currency: string;
  readonly status: string;
  readonly version: number;
}
export interface CartItemRow {
  readonly id: string;
  readonly productRef: string;
  readonly quantity: number;
  readonly unitPriceAmountMinor: number;
  readonly inventorySnapshot: number | null;
  readonly metadata: unknown;
}

type JsonWritable = string | number | boolean | { [key: string]: JsonWritable } | JsonWritable[];

function must<T>(result: Result<T, { message: string }>, what: string): T {
  if (!result.ok) {
    throw new UnexpectedError(`Corrupt cart row: invalid ${what} (${result.error.message})`);
  }
  return result.value;
}

function toMetadata(value: unknown): Readonly<Record<string, string>> | undefined {
  if (value === null || value === undefined || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (typeof v === "string") out[k] = v;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Persistence ↔ aggregate mapping for {@link Cart}. Mapping only — no I/O. */
export class CartMapper {
  static toDomain(row: CartRow, items: readonly CartItemRow[]): Cart {
    return Cart.reconstitute(
      UniqueEntityId.from(row.id),
      row.customerRef ?? undefined,
      row.sessionRef ?? undefined,
      row.currency,
      row.status as CartStatus,
      items.map((item) => {
        const snapshots: CartItemSnapshots = {
          unitPrice: must(Money.create(item.unitPriceAmountMinor, row.currency), "unit price"),
          ...(item.inventorySnapshot === null ? {} : { inventorySnapshot: item.inventorySnapshot }),
          ...(toMetadata(item.metadata)
            ? { metadata: toMetadata(item.metadata) as Record<string, string> }
            : {}),
        };
        return CartItem.create(
          UniqueEntityId.from(item.id),
          must(ProductRef.create(item.productRef), "product ref"),
          must(Quantity.create(item.quantity), "quantity"),
          snapshots,
        );
      }),
      row.version,
    );
  }

  static toCartRow(cart: Cart, tenantId: string) {
    return {
      id: cart.id.toString(),
      tenantId,
      customerRef: cart.customerRef ?? null,
      sessionRef: cart.sessionRef ?? null,
      currency: cart.currency,
      status: cart.status,
      version: 1,
    };
  }

  /** Mutable state written on the optimistic-locking update path (status + owner binding). */
  static toCartUpdate(cart: Cart) {
    return { customerRef: cart.customerRef ?? null, status: cart.status };
  }

  static toItemRows(cart: Cart, tenantId: string) {
    return cart.items.map((item) => ({
      id: item.id.toString(),
      tenantId,
      cartId: cart.id.toString(),
      productRef: item.productRef.value,
      quantity: item.quantity.value,
      unitPriceAmountMinor: item.unitPrice.amountMinor,
      inventorySnapshot: item.inventorySnapshot ?? null,
      metadata: (item.metadata ? { ...item.metadata } : {}) as JsonWritable,
    }));
  }
}
