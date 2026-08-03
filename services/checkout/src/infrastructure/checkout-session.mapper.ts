import { UniqueEntityId } from "@platform/domain";
import type { CheckoutSession } from "../domain/checkout-session";
import { CheckoutSession as Session } from "../domain/checkout-session";
import {
  CheckoutAddress,
  type CheckoutAddressProps,
} from "../domain/value-objects/checkout-address";
import { CheckoutItem } from "../domain/value-objects/checkout-item";
import { CheckoutState, type CheckoutStateValue } from "../domain/value-objects/checkout-state";
import { CheckoutTotals, type CheckoutTotalsProps } from "../domain/value-objects/checkout-totals";
import { PaymentSelection, ShippingSelection } from "../domain/value-objects/selections";

/**
 * The composite checkout state (items, addresses, selections, snapshots, totals) is persisted as JSONB
 * columns on `checkout_sessions` — read-model friendly and matched to how the whole session is read/written
 * as a unit. `unknown` JSON fields are trusted on read (G-12).
 */
export interface CheckoutSessionRow {
  readonly id: string;
  readonly cartRef: string;
  readonly customerRef: string | null;
  readonly sessionRef: string | null;
  readonly currency: string;
  readonly items: unknown;
  readonly billingAddress: unknown;
  readonly shippingAddress: unknown;
  readonly shippingSelection: unknown;
  readonly paymentSelection: unknown;
  readonly taxMinor: number | null;
  readonly discountMinor: number | null;
  readonly totals: unknown;
  readonly state: string;
  readonly orderRef: string | null;
  readonly version: number;
}

interface StoredItem {
  readonly productRef: string;
  readonly quantity: number;
  readonly unitPriceMinor: number;
  readonly inventoryAvailable?: number;
}

function toItems(value: unknown): CheckoutItem[] {
  return (Array.isArray(value) ? value : []).map((raw) => CheckoutItem.from(raw as StoredItem));
}

/** A JSON column stores `{}` (or null) when unset — treat an object without the sentinel key as absent. */
function present(value: unknown, key: string): Record<string, unknown> | null {
  if (value === null || value === undefined || typeof value !== "object") return null;
  const obj = value as Record<string, unknown>;
  return key in obj ? obj : null;
}

function toAddress(value: unknown): CheckoutAddress | null {
  const obj = present(value, "name");
  return obj === null ? null : CheckoutAddress.from(obj as unknown as CheckoutAddressProps);
}

/** Persistence ↔ aggregate mapping for {@link CheckoutSession}. Mapping only — no I/O. */
export class CheckoutSessionMapper {
  static toDomain(row: CheckoutSessionRow): CheckoutSession {
    const shipping = present(row.shippingSelection, "method") as {
      method: string;
      amountMinor: number;
    } | null;
    const payment = present(row.paymentSelection, "method") as { method: string } | null;
    const totals = present(row.totals, "grandTotalMinor");
    return Session.reconstitute(
      {
        cartRef: row.cartRef,
        customerRef: row.customerRef,
        sessionRef: row.sessionRef,
        currency: row.currency,
        items: toItems(row.items),
        billingAddress: toAddress(row.billingAddress),
        shippingAddress: toAddress(row.shippingAddress),
        shippingSelection:
          shipping === null
            ? null
            : ShippingSelection.from({
                method: shipping.method,
                amountMinor: shipping.amountMinor,
              }),
        paymentSelection:
          payment === null ? null : PaymentSelection.from({ method: payment.method }),
        taxMinor: row.taxMinor,
        discountMinor: row.discountMinor,
        totals:
          totals === null ? null : CheckoutTotals.from(totals as unknown as CheckoutTotalsProps),
        state: CheckoutState.from(row.state as CheckoutStateValue),
        orderRef: row.orderRef,
      },
      UniqueEntityId.from(row.id),
      row.version,
    );
  }

  static toRow(session: CheckoutSession, tenantId: string) {
    return {
      id: session.id.toString(),
      tenantId,
      version: 1,
      ...CheckoutSessionMapper.fields(session),
    };
  }

  /** Mutable state written on the optimistic-locking update path. */
  static toUpdate(session: CheckoutSession) {
    return CheckoutSessionMapper.fields(session);
  }

  private static fields(session: CheckoutSession) {
    const b = session.billingAddress;
    const s = session.shippingAddress;
    const t = session.totals;
    return {
      cartRef: session.cartRef,
      customerRef: session.customerRef,
      sessionRef: session.sessionRef,
      currency: session.currency,
      items: session.items.map((i) => ({
        productRef: i.productRef,
        quantity: i.quantity,
        unitPriceMinor: i.unitPriceMinor,
        ...(i.inventoryAvailable !== undefined ? { inventoryAvailable: i.inventoryAvailable } : {}),
      })),
      billingAddress:
        b === null
          ? {}
          : {
              name: b.name,
              line1: b.line1,
              city: b.city,
              postalCode: b.postalCode,
              country: b.country,
            },
      shippingAddress:
        s === null
          ? {}
          : {
              name: s.name,
              line1: s.line1,
              city: s.city,
              postalCode: s.postalCode,
              country: s.country,
            },
      shippingSelection: session.shippingSelection
        ? {
            method: session.shippingSelection.method,
            amountMinor: session.shippingSelection.amountMinor,
          }
        : {},
      paymentSelection: session.paymentSelection ? { method: session.paymentSelection.method } : {},
      taxMinor: session.taxMinor,
      discountMinor: session.discountMinor,
      totals:
        t === null
          ? {}
          : {
              subtotalMinor: t.subtotalMinor,
              taxMinor: t.taxMinor,
              shippingMinor: t.shippingMinor,
              discountMinor: t.discountMinor,
              grandTotalMinor: t.grandTotalMinor,
            },
      state: session.state.value,
      orderRef: session.orderRef,
    };
  }
}
