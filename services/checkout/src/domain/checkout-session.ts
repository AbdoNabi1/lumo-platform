import { AggregateRoot, BusinessRuleError, type UniqueEntityId } from "@platform/domain";
import { CheckoutCompleted } from "./events/checkout-completed.event";
import { CheckoutFailed } from "./events/checkout-failed.event";
import { CheckoutState } from "./value-objects/checkout-state";

interface CheckoutSessionProps {
  readonly cartRef: string;
  readonly customerRef: string;
  state: CheckoutState;
  orderRef: string | null;
}

/**
 * Fronts the purchase saga: a session opened for a cart that ends `completed` (an order was placed +
 * paid) or `failed` (a step failed + compensated). The cross-context orchestration itself
 * (Pricing → Inventory → Payments → Orders, with compensation) is the saga's job — deferred until a
 * workflow engine + sync clients exist; this aggregate owns only the session state + outcome events.
 * Cart/Order/Payment are referenced by bare id; no context is imported.
 */
export class CheckoutSession extends AggregateRoot<CheckoutSessionProps> {
  static start(id: UniqueEntityId, cartRef: string, customerRef: string): CheckoutSession {
    return new CheckoutSession(
      { cartRef, customerRef, state: CheckoutState.started(), orderRef: null },
      id,
    );
  }

  /**
   * Rebuilds a persisted session exactly as stored — no domain events raised, persisted
   * `version` carried for optimistic locking (ADR-0003, G-12).
   */
  static reconstitute(
    id: UniqueEntityId,
    cartRef: string,
    customerRef: string,
    state: CheckoutState,
    orderRef: string | null,
    version: number,
  ): CheckoutSession {
    return new CheckoutSession({ cartRef, customerRef, state, orderRef }, id, version);
  }

  complete(orderRef: string, eventId: string, occurredAt: Date): void {
    this.ensureStarted();
    this.props.state = CheckoutState.completed();
    this.props.orderRef = orderRef;
    this.addDomainEvent(
      new CheckoutCompleted(
        { eventId, aggregateId: this.id, occurredAt },
        { cartRef: this.props.cartRef, customerRef: this.props.customerRef, orderRef },
      ),
    );
  }

  fail(reason: string, eventId: string, occurredAt: Date): void {
    this.ensureStarted();
    this.props.state = CheckoutState.failed();
    this.addDomainEvent(
      new CheckoutFailed(
        { eventId, aggregateId: this.id, occurredAt },
        { cartRef: this.props.cartRef, customerRef: this.props.customerRef, reason },
      ),
    );
  }

  get cartRef(): string {
    return this.props.cartRef;
  }

  get customerRef(): string {
    return this.props.customerRef;
  }

  get state(): CheckoutState {
    return this.props.state;
  }

  get orderRef(): string | null {
    return this.props.orderRef;
  }

  private ensureStarted(): void {
    if (!this.props.state.isStarted) {
      throw new BusinessRuleError(`Checkout session is already ${this.props.state.value}`);
    }
  }
}
