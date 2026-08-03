export { wireCheckout } from "./composition";
export type { CheckoutWiringDeps, WiredCheckout } from "./composition";
export { CheckoutController } from "./interfaces/checkout.controller";
export type { ControllerResponse } from "./interfaces/presenter";
export { CheckoutSession } from "./domain/checkout-session";
export type { OrderDraft, PaymentIntentRequest } from "./domain/checkout-session";
export type { CheckoutSessionRepository } from "./domain/checkout-session-repository";
export { ValidateCheckout } from "./application/checkout-orchestration.use-cases";
export type {
  CheckoutSessionRef,
  ValidationOutput,
} from "./application/checkout-orchestration.use-cases";
export {
  GenerateOrderDraft,
  GeneratePaymentIntentRequest,
} from "./application/checkout-handoff.use-cases";
export { CompleteCheckout } from "./application/complete-checkout.use-case";
export type {
  CompleteCheckoutInput,
  CompleteCheckoutOutput,
} from "./application/complete-checkout.use-case";
export { FailCheckout } from "./application/fail-checkout.use-case";
export type { FailCheckoutInput, FailCheckoutOutput } from "./application/fail-checkout.use-case";
export {
  PrismaCheckoutSessionRepository,
  type PrismaCheckoutSessionRepositoryDeps,
} from "./infrastructure/prisma-checkout-session-repository";
export type {
  PricingValidationPort,
  InventoryValidationPort,
  TaxCalculationPort,
  ShippingCalculationPort,
  PromotionValidationPort,
} from "./application/ports";
/** Canonical integration events Checkout publishes (runtime-verified by `checkoutModule`). */
export { CHECKOUT_PUBLISHED_EVENTS } from "./infrastructure/checkout-event-translator";
