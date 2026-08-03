// Finance M4 — consume-only event handlers + outbound finance.* publisher/translator.

export {
  type OrderPlacedEvent,
  type OrderPaidEvent,
  type PaymentCapturedEvent,
  type RefundIssuedEvent,
  type ReturnAcceptedEvent,
  type InventoryAdjustedEvent,
  type PriceChangedEvent,
  type MarketingSpendRecordedEvent,
  type AccountMapping,
  DEFAULT_ACCOUNT_MAPPING,
} from "./inbound-contracts";
export { FinanceConsumers, type PostingContext } from "./consumers";
export { FINANCE_PUBLISHED_EVENTS, type FinancePublishedEvent } from "./publisher";
