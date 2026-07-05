import { UniqueEntityId } from "@platform/domain";
import { CheckoutSession } from "../domain/checkout-session";
import { CheckoutState, type CheckoutStateValue } from "../domain/value-objects/checkout-state";

export interface CheckoutSessionRow {
  readonly id: string;
  readonly cartRef: string;
  readonly customerRef: string;
  readonly state: string;
  readonly orderRef: string | null;
  readonly version: number;
}

/** Persistence ↔ aggregate mapping for {@link CheckoutSession}. Mapping only — no I/O. */
export class CheckoutSessionMapper {
  static toDomain(row: CheckoutSessionRow): CheckoutSession {
    return CheckoutSession.reconstitute(
      UniqueEntityId.from(row.id),
      row.cartRef,
      row.customerRef,
      CheckoutState.from(row.state as CheckoutStateValue),
      row.orderRef,
      row.version,
    );
  }

  static toRow(session: CheckoutSession, tenantId: string) {
    return {
      id: session.id.toString(),
      tenantId,
      cartRef: session.cartRef,
      customerRef: session.customerRef,
      state: session.state.value,
      orderRef: session.orderRef,
      version: 1,
    };
  }
}
