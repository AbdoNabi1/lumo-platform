# 20 — Events catalog

> **Status: CONTRACT — 2026-06-28.** The complete catalog of **domain / system events** on the
> event backbone (Redpanda topics), complementing [05 — event-driven architecture](05-events-queues-workers-and-jobs.md).
> These are _inter-service_ events (not the analytics clickstream — that is [16](16-tracking-specification.md);
> the bridge event is `tracking.event.captured`). Payload schemas are field lists, not DDL/code.

## 1. Conventions (apply to all)

- **Topic name:** `<context>.<aggregate>.<event>.v<version>` (past tense). Partition key = aggregate id.
- **Delivery:** at-least-once via transactional outbox + Debezium; **consumers are idempotent** (keyed by event id). Every consumer has a DLQ + alert.
- **Priority:** `critical` (revenue/safety, lowest lag tolerance) · `high` · `normal` · `low`.
- **Retry policy keys:** `std` = exponential backoff + jitter, 5 attempts, then DLQ; `extended` = 8 attempts over hours (external integrations); `none` = best-effort, no DLQ (analytics-grade).
- **Retention keys:** `compacted` (keep latest per key) · `30d` · `13mo` (tracking/attribution replay) · `7y-archive` (financial/audit → object storage). Defaults: business events `30d`, plus CDC-fed read models.
- Every event carries the standard headers: `event_id`, `occurred_at`, `producer`, `trace_id`, `schema_version`, `tenant`/`household` where relevant. _(Implemented today: `messageId`, `type`, `eventVersion`, `contentType`, `correlationId`, `causationId`, plus `producer`/`tenantId` when present — ADR-0004. `trace_id` lands with OTel propagation in the broker sprint.)_

## 1.1 Implemented events — reconciliation (ADR-0004)

> **This table is the source of truth for the Phase-1 topics that exist in code.** Event names are
> canonically **3 segments** (`<context>.<aggregate>.<event>`, enforced by `topicFor`); rows
> elsewhere in this catalog that use older 2-segment shorthand (e.g. `cart.abandoned.v1`) or
> divergent names (e.g. `inventory.stock.adjusted.v1`, `payments.payment.captured.v1`) are
> **superseded** by the names below and will be normalized when their sections are next revised.

| Implemented topic                        | Producer  | Raised by                                                                 |
| ---------------------------------------- | --------- | ------------------------------------------------------------------------- |
| `catalog.product.created.v1`             | catalog   | `Product.create` — `{ sku, name, slug }`                                  |
| `catalog.product.published.v1`           | catalog   | `Product.publish`                                                         |
| `catalog.product.updated.v1`             | catalog   | `Product.update`                                                          |
| `catalog.product.unpublished.v1`         | catalog   | `Product.unpublish` — `{ sku, slug }`                                     |
| `catalog.product.archived.v1`            | catalog   | `Product.archive` — `{ sku, slug }`                                       |
| `catalog.product.variant_added.v1`       | catalog   | `Product.addVariant` — `{ sku, variantId, variantSku }`                   |
| `catalog.product.variant_removed.v1`     | catalog   | `Product.removeVariant` — `{ sku, variantId }`                           |
| `catalog.product.categorized.v1`         | catalog   | `Product.assignCategories` — `{ sku, categoryIds }`                       |
| `catalog.product.media_attached.v1`      | catalog   | `Product.attachMedia` — `{ sku, assetId }` (bare Media ref, ADR-0001)     |
| `catalog.product.media_detached.v1`      | catalog   | `Product.detachMedia` — `{ sku, assetId }`                               |
| `catalog.product.media_reordered.v1`     | catalog   | `Product.reorderMedia` — `{ sku, mediaRefs[] }` (gallery display order)   |
| `catalog.brand.created.v1`               | catalog   | `Brand.create` — `{ name, slug }`                                         |
| `catalog.brand.updated.v1`               | catalog   | `Brand.update` — `{ name, slug }`                                         |
| `catalog.category.created.v1`            | catalog   | `Category.create` — `{ name, slug, parentId }`                           |
| `catalog.category.moved.v1`              | catalog   | `Category.moveTo` — `{ parentId }`                                        |
| `catalog.product.deleted.v1`             | catalog   | `Product.delete` (Sprint 7.0) — `{ sku, slug }`                          |
| `catalog.product.variant_updated.v1`     | catalog   | `Product.updateVariant` (Sprint 7.0) — `{ sku, variantId, variantSku }`  |
| `catalog.brand.deleted.v1`                | catalog   | `Brand.delete` (Sprint 7.0) — `{ slug }`                                  |
| `catalog.category.deleted.v1`             | catalog   | `Category.delete` (Sprint 7.0) — `{ slug }`                               |
| `catalog.collection.created.v1`           | catalog   | `Collection.create` (Sprint 7.0, new aggregate) — `{ name, slug }`        |
| `catalog.collection.renamed.v1`           | catalog   | `Collection.rename` (Sprint 7.0) — `{ name, slug }`                       |
| `catalog.collection.deleted.v1`           | catalog   | `Collection.delete` (Sprint 7.0) — `{ slug }`                             |
| `catalog.collection.published.v1`         | catalog   | `Collection.publish` (Sprint 7.0) — `{ slug }`                            |
| `catalog.collection.unpublished.v1`       | catalog   | `Collection.unpublish` (Sprint 7.0) — `{ slug }`                          |
| `catalog.collection.product_added.v1`     | catalog   | `Collection.addProduct` (Sprint 7.0) — `{ slug, productId }`              |
| `catalog.collection.product_removed.v1`   | catalog   | `Collection.removeProduct` (Sprint 7.0) — `{ slug, productId }`           |
| `catalog.collection.products_reordered.v1`| catalog   | `Collection.reorderProducts` (Sprint 7.0) — `{ slug, productIds[] }`      |
| `media.asset.ready.v1`                   | media     | `Asset` ready transition                                                  |
| `pricing.price.changed.v1`               | pricing   | `Price.change` — `{ …, compareAtMinor?, costMinor? }`                     |
| `pricing.price.published.v1`             | pricing   | `Price.publish` — `{ …, compareAtMinor?, effectiveFrom?, effectiveTo?, taxClassRef? }` |
| `pricing.tax_class.created.v1`           | pricing   | `TaxClass.create` — `{ code, name }` (classification; rate is Finance's) |
| `pricing.pricing_rule.created.v1`        | pricing   | `PricingRule.create` — `{ priceListId, kind, value, priority }`          |
| `inventory.inventory_item.adjusted.v1`   | inventory | every `InventoryItem` quantity change — `reason ∈ received/adjusted/reserved/released/committed/transferred_out/transferred_in` |
| `inventory.warehouse.registered.v1`      | inventory | `Warehouse.register` — `{ code, name }`                                  |
| `inventory.warehouse.deactivated.v1`     | inventory | `Warehouse.deactivate` — `{ code }`                                      |
| `cart.cart.checked_out.v1`               | cart      | `Cart.checkOut`                                                           |
| `cart.cart.abandoned.v1`                 | cart      | `Cart.abandon`                                                            |
| `cart.cart.merged.v1`                    | cart      | `Cart.merge` — `{ sourceCartId, lineCount }` (guest → customer)          |
| `cart.cart.locked.v1`                    | cart      | `Cart.lock` — `{ ownerRef }` (frozen for checkout)                       |
| `cart.cart.saved.v1`                     | cart      | `Cart.saveForLater` — `{ ownerRef }`                                     |
| `cart.cart.expired.v1`                   | cart      | `Cart.expire` — `{ ownerRef, lineCount }`                               |
| `checkout.checkout_session.completed.v1` | checkout  | `CheckoutSession.complete`                                                |
| `checkout.checkout_session.failed.v1`    | checkout  | `CheckoutSession.fail`                                                    |
| `checkout.checkout_session.recalculated.v1` | checkout | `CheckoutSession.recalculateTotals` — assembled totals snapshot        |
| `checkout.checkout_session.locked.v1`    | checkout  | `CheckoutSession.lock` — frozen while payment is in flight               |
| `checkout.checkout_session.expired.v1`   | checkout  | `CheckoutSession.expire` — TTL breach                                    |
| `orders.order.placed.v1`                 | orders    | `Order.place` (legacy path)                                              |
| `orders.order.paid.v1`                   | orders    | `Order.markPaid` (legacy path)                                           |
| `orders.order.refunded.v1`               | orders    | `Order.refund` / `Order.transition("refunded")`                          |
| `orders.order.{created,confirmed,cancelled,held,resumed}.v1` | orders | `Order.createFromCheckout` + validated lifecycle transitions (`OrderTransitioned` → `orders.order.<status>`) |
| `orders.order.{awaiting_payment,payment_requested,payment_received,payment_failed}.v1` | orders | payment-lifecycle transitions |
| `orders.order.{ready_for_fulfillment,fulfillment_requested,fulfilled,partially_fulfilled,delivered}.v1` | orders | fulfillment-lifecycle transitions |
| `orders.order.{return_requested,returned,refund_requested,closed}.v1` | orders | returns/closure transitions |
| `payments.payment_intent.captured.v1`    | payments  | `PaymentIntent.capture` (legacy saga path)                               |
| `payments.payment_intent.failed.v1`      | payments  | `PaymentIntent.fail` (legacy saga path)                                  |
| `payments.payment_intent.refunded.v1`    | payments  | `PaymentIntent.refund` (legacy saga path)                                |
| `payments.intent.{created,processing,authorized,capture_requested,captured,failed,cancelled,expired,partially_refunded,refunded,closed}.v1` | payments | validated lifecycle transitions (`PaymentTransitioned` → `payments.intent.<status>`) |
| `payments.refund.{requested,completed,failed}.v1` | payments | refund lifecycle (`RefundTransitioned` → `payments.refund.<state>`)      |
| `payments.webhook.received.v1`           | payments  | `PaymentIntent.recordWebhook` — replay-safe/idempotent                   |
| `fulfillment.order.{created,reservation_requested,reservation_confirmed,reservation_failed,picking_started,picking_completed,packing_started,packing_completed}.v1` | fulfillment | `FulfillmentOrder.create` + validated pre-ship lifecycle transitions (`FulfillmentTransitioned` → `fulfillment.order.<status>`) |
| `fulfillment.order.{shipment_created,shipment_dispatched,tracking_assigned,in_transit,out_for_delivery,delivered,delivery_failed,returned,cancelled,closed}.v1` | fulfillment | shipment + delivery lifecycle transitions (carrier-agnostic; carrier webhooks are replay-safe/idempotent) |
| `shipping.shipment.{created,cancelled,in_transit,out_for_delivery,delivered,delivery_failed,returned,exception,retried,closed}.v1` | shipping | validated carrier shipment lifecycle transitions (`ShipmentTransitioned` → the carried canonical type) |
| `shipping.label.{created,voided}.v1` · `shipping.carrier.{accepted,rejected}.v1` · `shipping.tracking.updated.v1` | shipping | label lifecycle, carrier accept/reject, and each appended carrier tracking scan (carrier-agnostic; carrier webhooks replay-safe) |
| `returns.request.{created,approved,rejected,rma_generated,closed}.v1` | returns | RMA request lifecycle transitions (`ReturnTransitioned` → the carried canonical type) |
| `returns.package.received.v1` · `returns.inspection.completed.v1` · `returns.items.{accepted,rejected}.v1` · `returns.{refund,replacement,repair}.requested.v1` | returns | package receipt (replay-safe warehouse callback), inspection outcome (idempotent), accept/reject, and the resolution decision (refund via the Payments port, retry-safe) |
| `notifications.notification.{created,queued,sent,delivered,failed,retrying,cancelled,expired,dead_letter}.v1` | notifications | validated delivery-lifecycle transitions (`NotificationTransitioned` → `notifications.notification.<status>`); idempotent creation, retry-safe delivery, replay-safe provider callbacks |
| `promotions.promotion.{created,scheduled,activated,paused,resumed,expired,archived,applied}.v1` | promotions | promotion lifecycle + application (`PromotionTransitioned` → the carried canonical type). Promotions only DETERMINE a discount — Pricing owns prices, Checkout applies, Orders snapshot |
| `coupons.coupon.{issued,redeemed,disabled,expired,depleted}.v1` | coupons | coupon lifecycle + idempotent redemption (`CouponTransitioned`). Coupons only AUTHORIZE a promotion; they compute no discount |
| `loyalty.account.{opened,suspended,closed}.v1` · `loyalty.points.{earned,spent}.v1` · `loyalty.tier.upgraded.v1` · `loyalty.reward.redeemed.v1` · `loyalty.referral.rewarded.v1` | loyalty | points-wallet facts (`LoyaltyTransitioned`); idempotent earn/spend. Loyalty captures no payment; rewards never modify orders |
| `wishlist.wishlist.{created,shared,unshared,archived}.v1` · `wishlist.item.{added,removed,moved_to_cart}.v1` | wishlist | wishlist + item facts (`WishlistTransitioned`); idempotent add. Wishlist owns no product data and never modifies the cart (move-to-cart is a Cart port call + event) |
| `reviews.review.{submitted,published,rejected,flagged,removed,voted,reported,responded}.v1` | reviews | review lifecycle + votes/reports/response (`ReviewTransitioned`). Verified-purchase decided by Orders; moderation replay-safe. Reviews never modify products (product/customer refs only) |
| `search.index.{created,rebuilding,activated,disabled}.v1` · `search.document.{indexed,removed}.v1` · `search.synonyms.updated.v1` · `search.suggestion.upserted.v1` · `search.query.logged.v1` | search | search-index config + async document indexing + query-log facts (`IndexTransitioned`, ADR-0020). Search owns the index only; Catalog is the source of truth |
| `recommendations.model.{created,trained,activated,retired}.v1` · `recommendations.set.{generated,cleared}.v1` | recommendations | model lifecycle + generated relationship sets (`ModelTransitioned`, ADR-0020). Event-driven, replay-safe; owns no products (relationships over the shared index only) |
| `reporting.report_definition.{created,activated,scheduled,archived}.v1` · `reporting.report.generated.v1` · `reporting.dashboard.{created,tile_added,archived}.v1` | reporting | Analytics reporting/dashboard layer (`ReportingTransitioned`). Consumes events only; references the semantic metric/dimension catalog (Analytics owns the definitions, D-064); owns no business entities |
| `feature_flags.flag.{created,environment_updated,rule_added,killed,restored,archived}.v1` | feature-flags | flag lifecycle + rollout/targeting/kill-switch/audit (`FlagTransitioned`). Production source of truth behind the `@platform/feature-flags` contract (extends it); never owns experiments. Per-evaluation decisions not emitted |
| `experiment.experiment.{created,started,paused,resumed,completed,archived}.v1` · `experiment.result.recorded.v1` · `experiment.winner.declared.v1` | experimentation | A/B & multivariate experiment analysis (`ExperimentTransitioned`); winner detection. Feature Flags own rollout (referenced) — Experimentation owns analysis only |
| `automation.workflow.{created,activated,paused,archived}.v1` · `automation.execution.{started,succeeded,failed,retrying,dead_letter}.v1` | automation | event-driven/scheduled workflow + execution lifecycle (`WorkflowTransitioned`); retry/dead-letter, idempotent + replay-safe. Orchestrates only — owns no business entities (dispatches via ports/events) |
| `content.content_block.{created,submitted,published,scheduled,rolled_back,localized,archived}.v1` | content | reusable modular content lifecycle (`ContentTransitioned`); versioned/scheduled/localized, idempotent + replay-safe publish. Decoupled from Catalog/Media (body references by ref); Experience/Pages consume |
| `localization.locale.{registered,enabled,disabled,made_default}.v1` · `localization.translation_set.{created,updated,fallback_set,published}.v1` | localization | locale registry + translation-set lifecycle + fallback chains (`LocalizationTransitioned`). Owns translations; localized pages/components/SEO reference by ref |
| `media.folder.{created,renamed,moved,archived}.v1` · `media.media_asset.{registered,moved,updated,usage_recorded,archived}.v1` | media | Media Library organization facts (`MediaLibraryChanged`) — folders, tags, collections, responsive variants, usage refs. Reuses `@platform/storage`; NEVER stores files (references by storage key) |
| `seo.seo_profile.{created,updated,published}.v1` · `seo.redirect.{created,updated,disabled}.v1` · `seo.sitemap.generated.v1` · `seo.robots_policy.updated.v1` | seo | SEO metadata facts (`SeoChanged`) — canonical/OG/Twitter/JSON-LD/robots, redirects, sitemap generation, robots policy. Owns metadata only; consumes content by ref (never owns pages) |
| `components.component_definition.{created,updated,published,deprecated}.v1` | components | schema-driven component contract lifecycle (`ComponentTransitioned`); marketplace/plugin/AI extension via `source`. Owns the rendering contract only — Experience owns instances, Theme owns appearance |
| `theme.theme.{created,updated,published,rolled_back,archived}.v1` | theme | theme lifecycle + version history (`ThemeTransitioned`). Owns appearance only — seeded from the frozen `@platform/design` tokens (never duplicated); Experience references a theme by ref |
| `experience.experience.{created,updated,previewed,published,scheduled,rolled_back,archived}.v1` | experience | Experience Builder + Layout Engine facts (`ExperienceTransitioned`) — Canvas (Sections/Slots/nested ComponentInstances) with version history, preview, scheduling, rollback. Owns layouts only; references Components/Content/Theme by ref |
| `pages.page.{created,updated,published,archived}.v1` · `pages.template.{created,published}.v1` | pages | Dynamic Pages routing + template facts (`PagesTransitioned`). Owns routing + templates only — binds Experience/SEO/Theme/Locale by ref; never stores duplicated content |
| `tenancy.tenant.{created,activated,suspended,cancelled,rebranded,subscription_linked}.v1` · `tenancy.workspace.{created,archived}.v1` | tenancy | tenant + workspace lifecycle (`TenancyChanged`, ADR-0008 addendum). Upstream of everything; owns tenant identity. `tenant.id` IS the `tenantId` primitive. PII-free |
| `platform.usage.recorded.v1` | any context | the canonical generic usage contract (`@platform/usage`, ADR-0018 §C): `{ tenant, resource, amount, unit, occurredAt, metadata }`. **No producer knows any consumer** — Licensing/Billing/Analytics/AI consume independently |
| `licensing.plan.{created,draft_updated,version_scheduled,version_published,version_cloned,version_archived,rolled_back}.v1` | licensing | versioned-plan lifecycle (`LicensingChanged`, ADR-0018 addendum §A). Versions are immutable once published; a Subscription pins one, so publishing never affects existing subscribers |
| `licensing.subscription.{started,activated,upgraded,downgraded,grace,expired,suspended,resumed,cancelled,renewed}.v1` | licensing | subscription lifecycle (pinned to an immutable `PlanVersion`) |
| `licensing.feature_override.{set,cleared}.v1` | licensing | manual merchant/platform feature overrides (ADR-0018 §D, legacy). Distinct from developer feature flags |
| `licensing.merchant_capability.{granted,revoked}.v1` | licensing | the operational override layer (`MerchantCapabilities`, ADR-0018 addendum-2 §F) — grant source (manual/temporary/trial/beta/enterprise/sales/support) + expiry + audit history. 5-tier evaluation: Platform Emergency > Merchant Manual > Plan Entitlement > Feature Availability > Developer Flag |
| `licensing.subscription.{paused,policy_updated}.v1` | licensing | subscription lifecycle extension (ADR-0018 addendum-2 §H) — pause/resume, renewal schedule/grace/retry policy. `Invoice`/`Credit` unchanged |
| `tenancy.workspace.configured.v1` | tenancy | workspace white-label/storefront config set (theme/branding/domain/locale/currency/timezone/markets; ADR-0008 addendum-2 §2) |
| `licensing.usage_counter.{recorded,reset}.v1` | licensing | event-sourced usage counters consumed from `platform.usage.recorded` (Licensing owns no source data) |
| `licensing.invoice.{issued,paid,voided}.v1` · `licensing.credit.{granted,consumed,expired}.v1` | licensing | billing — invoices collected via the Payments port (ADR-0012) + posted to the Finance ledger (ADR-0024); credits granted/consumed/expired |
| `identity.customer.registered.v1`        | identity  | `Customer.register` — payload is `{ customerId }` only (no PII, ADR-0006) |
| `identity.customer.consent_changed.v1`   | identity  | `Customer.changeConsent`                                                  |
| `identity.user.created.v1`               | identity  | `User.create` — payload `{ userId, tenantId }` (no PII, ADR-0006)          |
| `identity.user.updated.v1`               | identity  | `User.rename` — payload `{ userId }`                                       |
| `identity.user.deactivated.v1`           | identity  | `User.deactivate` — payload `{ userId }` (Identity never hard-deletes)     |
| `identity.organization.created.v1`       | identity  | `Organization.create` — payload `{ organizationId, slug, tenantId }`       |
| `identity.membership.created.v1`         | identity  | `Membership.create` — payload `{ membershipId, userId, organizationId, role }` |
| `identity.membership.role_changed.v1`    | identity  | `Membership.changeRole` — role is a NAME reference; permissions are Keto's (ADR-0007/0023), so NO `identity.permission.*` is emitted |
| `customer360.identity.link_observed.v1`  | customer360 | `ObserveIdentityLink` — one row per observed edge (`{ fromType, fromValue, toType, toValue, confidence, source }`); reuses `@platform/tracking`'s `classifyEdge` |
| `customer360.identity.merged.v1`         | customer360 | `MergeIdentities` — explicit provenance-carrying decision (`{ decisionId, subjectType, subjectValue, mergedType, mergedValue, reason, actor }`), FF-CDP-03 |
| `customer360.identity.split.v1`          | customer360 | `SplitIdentity` — retracts one observed edge from future resolution without deleting it (`{ decisionId, retractedFromType, retractedFromValue, retractedToType, retractedToValue, reason, actor }`) |
| `customer360.profile.created.v1`         | customer360 | `UpdateProfileProjection` — the identifier's first field ever recorded (`{ identifierType, identifierValue, field, source, confidence, version }`, no field value on the wire — ADR-0006) |
| `customer360.profile.updated.v1`         | customer360 | `UpdateProfileProjection` — a field change on an already-created profile (same payload shape as `.created`) |
| `customer360.profile.rebuilt.v1`         | customer360 | `RebuildProfileProjection` — the current-view cache was recomputed from history (`{ identifierType, identifierValue, fieldCount, version }`); a recovery signal, not a data change |
| `customer360.session.started.v1`         | customer360 | `ObserveSession` / `ResumeSession` / `SplitSession` — a new session opened (first activity, timeout rollover, resume, or split continuation) (`{ sessionId, visitorId, deviceId?, journeyId?, source? }`) |
| `customer360.session.updated.v1`         | customer360 | `ObserveSession` — one more activity folded into an already-open session (`{ sessionId, pageCount }`) |
| `customer360.session.closed.v1`          | customer360 | `ObserveSession` (timeout) / `CloseSession` (manual_logout/browser_restart/device_change) / `SplitSession` (explicit_split) — a session transitioned to closed (`{ sessionId, closeReason, pageCount }`) |
| `customer360.session.merged.v1`          | customer360 | `MergeSession` — explicit, provenance-carrying assertion that two independently tracked sessions belong to one journey (`{ transitionId, visitorId, fromSessionId, toSessionId, reason, actor }`); journey-graph-only, never touches the Identity Graph |
| `customer360.session.split.v1`           | customer360 | `SplitSession` — explicit correction for a session spanning two visits/people; closes the original and opens a new one for activity from the split point forward (`{ transitionId, visitorId, fromSessionId, toSessionId, reason, actor }`) |
| `customer360.attribute.created.v1`       | customer360 | `UpdateComputedAttributeProjection` — the identifier's first computed attribute ever recorded (`{ identifierType, identifierValue, attribute, definitionId, definitionVersion, version }`, no attribute value on the wire — ADR-0006) |
| `customer360.attribute.updated.v1`       | customer360 | `UpdateComputedAttributeProjection` — an existing computed attribute's value actually changed (same payload shape as `.created`); never raised for a no-op re-evaluation |
| `customer360.attribute.rebuilt.v1`       | customer360 | `RebuildComputedAttributes` — the current-view cache was recomputed from history (`{ identifierType, identifierValue, attributeCount, version }`); a recovery signal, not a data change |
| `customer360.segment.created.v1`         | customer360 | `CreateSegment` — a new segment definition was authored (`{ segmentId, name, version }`, no rule set on the wire — ADR-0006) |
| `customer360.segment.updated.v1`         | customer360 | `UpdateSegment` — an existing segment definition's rule set/metadata changed (same payload shape as `.created`) |
| `customer360.segment.deleted.v1`         | customer360 | `DeleteSegment` — a segment definition was removed from future evaluation (`{ segmentId, version }`); never cascades into `SegmentMembership`/`SegmentHistory` |
| `customer360.segment_membership.entered.v1` | customer360 | `UpdateSegmentMembershipProjection` — an identifier's evaluation transitioned into a segment (`{ identifierType, identifierValue, segmentId, definitionId, definitionVersion, version }`, no evaluated fact values on the wire — ADR-0006); never raised for a no-op or version-bump-only re-evaluation |
| `customer360.segment_membership.exited.v1`  | customer360 | `UpdateSegmentMembershipProjection` — an identifier's evaluation transitioned out of a segment (same payload shape as `.entered`) |
| `customer360.segment_membership.rebuilt.v1` | customer360 | `RebuildSegmentMembership` — one `(identifier, segmentId)` cache row was recomputed from history (`{ identifierType, identifierValue, segmentId, status, version }`); a recovery signal, not a data change |

## 2. Authentication

| Event                         | Description           | Payload (key fields)                    | Producer | Consumers            | Priority | Retry | Retention  |
| ----------------------------- | --------------------- | --------------------------------------- | -------- | -------------------- | -------- | ----- | ---------- |
| `identity.session.started.v1` | Login succeeded       | session_id, customer_id, method, device | Identity | Analytics, Marketing | high     | std   | 13mo       |
| `identity.session.ended.v1`   | Logout/expiry         | session_id, reason                      | Identity | Analytics            | normal   | none  | 30d        |
| `identity.mfa.challenged.v1`  | Step-up issued        | customer_id, factor, result             | Identity | Security/Audit       | high     | std   | 7y-archive |
| `identity.token.issued.v1`    | Access/refresh issued | subject, aud, exp                       | Identity | Audit                | normal   | none  | 30d        |
| `identity.token.revoked.v1`   | Token revoked         | subject, reason                         | Identity | Gateway, Audit       | critical | std   | 7y-archive |

## 3. Permissions

| Event                                 | Description                           | Payload                                           | Producer | Consumers          | Priority | Retry | Retention  |
| ------------------------------------- | ------------------------------------- | ------------------------------------------------- | -------- | ------------------ | -------- | ----- | ---------- |
| `identity.role.assigned.v1`           | Role granted                          | user_id, role, granted_by, expires_at             | Identity | Authz cache, Audit | high     | std   | 7y-archive |
| `identity.role.revoked.v1`            | Role removed                          | user_id, role                                     | Identity | Authz cache, Audit | critical | std   | 7y-archive |
| `identity.permission.decision.v1`     | Authz decision (deny/grant) for audit | subject, object, action, decision, policy_version | Authz    | Audit              | normal   | none  | 7y-archive |
| `identity.access_review.completed.v1` | Quarterly review done                 | scope, reviewer, findings                         | Identity | Audit              | low      | none  | 7y-archive |

## 4. Storefront / customer

| Event                             | Description                                    | Payload                           | Producer           | Consumers                                    | Priority | Retry | Retention  |
| --------------------------------- | ---------------------------------------------- | --------------------------------- | ------------------ | -------------------------------------------- | -------- | ----- | ---------- |
| `identity.customer.registered.v1` | New account                                    | customer_id, household_id, source | Identity           | Marketing, Analytics, Loyalty                | high     | std   | 13mo       |
| `identity.consent.changed.v1`     | Consent update                                 | customer_id, categories           | Identity           | Tracking, Marketing, Audit                   | critical | std   | 7y-archive |
| `cart.item_added.v1`              | Item added to cart                             | cart_id, item_id, qty, price      | Cart               | Inventory(reserve), Marketing, Analytics     | high     | std   | 30d        |
| `cart.item_removed.v1`            | Item removed                                   | cart_id, item_id                  | Cart               | Inventory(release), Analytics                | normal   | std   | 30d        |
| `cart.abandoned.v1`               | Cart inactivity threshold                      | cart_id, customer_id?, value      | Cart               | Automation (recovery), Analytics             | high     | std   | 30d        |
| `wishlist.item_added.v1`          | Wishlist add                                   | wishlist_id, item_id, customer_id | Reviews/Social     | Marketing, Analytics                         | low      | none  | 30d        |
| `tracking.event.captured.v1`      | A validated clickstream event (bridge to [16]) | full tracking envelope            | Tracking collector | Analytics, Attribution, Conversion forwarder | high     | none  | 13mo       |

## 5. Inventory

| Event                              | Description          | Payload                                         | Producer  | Consumers                         | Priority | Retry | Retention |
| ---------------------------------- | -------------------- | ----------------------------------------------- | --------- | --------------------------------- | -------- | ----- | --------- |
| `inventory.stock.reserved.v1`      | Reservation created  | item_id, warehouse_id, qty, cart_id, expires_at | Inventory | Cart/Checkout                     | critical | std   | 30d       |
| `inventory.stock.released.v1`      | Reservation released | reservation_id, reason                          | Inventory | Cart                              | high     | std   | 30d       |
| `inventory.reservation.expired.v1` | TTL expiry           | reservation_id                                  | Inventory | Cart, Analytics                   | high     | std   | 30d       |
| `inventory.stock.adjusted.v1`      | On-hand change       | item_id, delta, reason                          | Inventory | Feed engine, Search, Analytics    | high     | std   | 30d       |
| `inventory.stock.low.v1`           | Below reorder point  | item_id, on_hand                                | Inventory | Feed engine, Notifications, Admin | normal   | std   | 30d       |
| `inventory.stock.depleted.v1`      | Hit zero             | item_id                                         | Inventory | Feed engine (delta), Search       | critical | std   | 30d       |

## 6. Payments

| Event                            | Description           | Payload                               | Producer | Consumers                               | Priority | Retry    | Retention  |
| -------------------------------- | --------------------- | ------------------------------------- | -------- | --------------------------------------- | -------- | -------- | ---------- |
| `payments.intent.created.v1`     | Payment intent opened | intent_id, order_id, amount, currency | Payments | Checkout (saga)                         | high     | std      | 7y-archive |
| `payments.payment.authorized.v1` | Auth ok               | intent_id, provider_ref               | Payments | Orders (saga)                           | critical | std      | 7y-archive |
| `payments.payment.captured.v1`   | Funds captured        | payment_id, amount                    | Payments | Orders, Analytics                       | critical | std      | 7y-archive |
| `payments.payment.failed.v1`     | Auth/capture failed   | intent_id, code                       | Payments | Checkout (compensate), Analytics        | critical | std      | 7y-archive |
| `payments.refund.issued.v1`      | Refund processed      | payment_id, amount                    | Payments | Orders, Analytics(net rev), Attribution | critical | std      | 7y-archive |
| `payments.webhook.received.v1`   | PSP webhook ingested  | provider, type, ref                   | Payments | Payments (internal)                     | high     | extended | 30d        |

## 7. Orders

| Event                       | Description   | Payload                                                      | Producer | Consumers                                          | Priority | Retry | Retention  |
| --------------------------- | ------------- | ------------------------------------------------------------ | -------- | -------------------------------------------------- | -------- | ----- | ---------- |
| `orders.order.placed.v1`    | Order created | order_id, customer_id, items[], totals, attribution snapshot | Orders   | Inventory, Payments, Marketing, Analytics, Loyalty | critical | std   | 7y-archive |
| `orders.order.paid.v1`      | Order paid    | order_id                                                     | Orders   | Fulfillment, Analytics(conversion)                 | critical | std   | 7y-archive |
| `orders.order.fulfilled.v1` | Fulfilled     | order_id                                                     | Orders   | Notifications, Marketing(post-purchase)            | high     | std   | 7y-archive |
| `orders.order.cancelled.v1` | Cancelled     | order_id, reason                                             | Orders   | Inventory(release), Analytics                      | high     | std   | 7y-archive |
| `orders.order.refunded.v1`  | Refunded      | order_id, amount                                             | Orders   | Analytics, Attribution, Loyalty                    | critical | std   | 7y-archive |

## 8. Shipping

| Event                              | Description      | Payload                             | Producer | Consumers                            | Priority | Retry    | Retention  |
| ---------------------------------- | ---------------- | ----------------------------------- | -------- | ------------------------------------ | -------- | -------- | ---------- |
| `orders.shipment.created.v1`       | Shipment created | shipment_id, order_id, warehouse_id | Orders   | Notifications                        | high     | std      | 7y-archive |
| `orders.shipment.label_created.v1` | Label purchased  | shipment_id, carrier, tracking      | Orders   | Notifications                        | normal   | extended | 7y-archive |
| `orders.shipment.shipped.v1`       | Dispatched       | shipment_id, tracking               | Orders   | Notifications, Marketing, Analytics  | high     | std      | 7y-archive |
| `orders.shipment.delivered.v1`     | Delivered        | shipment_id, delivered_at           | Orders   | Marketing(review request), Analytics | normal   | std      | 7y-archive |
| `orders.shipment.returned.v1`      | Returned         | shipment_id, reason                 | Orders   | Inventory, Analytics                 | high     | std      | 7y-archive |

> **Implemented (Sprint 4.9): the Fulfillment context owns the fulfillment/shipment lifecycle.** The
> `orders.shipment.*` rows above are the pre-4.9 planning names; the built lifecycle facts are
> `fulfillment.order.<status>` (below). Fulfillment reserves/modifies no stock, modifies no order,
> captures no payment, and calculates no price/tax/shipping cost — it references those contexts through
> outbound ports (Orders/Inventory/Shipping/Notifications) only.

| Event                                     | Description               | Payload (key fields)             | Producer    | Consumers                          | Priority | Retry    | Retention  |
| ----------------------------------------- | ------------------------- | -------------------------------- | ----------- | ---------------------------------- | -------- | -------- | ---------- |
| `fulfillment.order.created.v1`            | Fulfillment opened        | order_ref, status                | Fulfillment | Orders, Notifications              | high     | std      | 7y-archive |
| `fulfillment.order.reservation_confirmed.v1` | Inventory confirmed reserve | order_ref, status             | Fulfillment | Orders, Analytics                  | high     | std      | 7y-archive |
| `fulfillment.order.shipment_created.v1`   | Shipment created (carrier) | order_ref, carrier              | Fulfillment | Notifications                      | high     | std      | 7y-archive |
| `fulfillment.order.tracking_assigned.v1`  | Carrier tracking assigned | order_ref, carrier, tracking_number | Fulfillment | Notifications, Orders           | normal   | extended | 7y-archive |
| `fulfillment.order.shipment_dispatched.v1` | Dispatched               | order_ref, tracking_number       | Fulfillment | Notifications, Analytics           | high     | std      | 7y-archive |
| `fulfillment.order.out_for_delivery.v1`   | Out for delivery          | order_ref, tracking_number       | Fulfillment | Notifications                      | normal   | std      | 7y-archive |
| `fulfillment.order.delivered.v1`          | Delivered                 | order_ref, delivered_at (attempt)| Fulfillment | Orders, Marketing, Analytics       | high     | std      | 7y-archive |
| `fulfillment.order.delivery_failed.v1`    | Delivery attempt failed   | order_ref, status                | Fulfillment | Notifications, Orders              | high     | std      | 7y-archive |
| `fulfillment.order.returned.v1`           | Returned                  | order_ref, status                | Fulfillment | Orders, Inventory, Analytics       | high     | std      | 7y-archive |

_(The remaining validated transitions — `reservation_requested`, `reservation_failed`, `picking_*`,
`packing_*`, `in_transit`, `cancelled`, `closed` — publish under the same `fulfillment.order.<status>`
convention; see the reconciliation table in §1.1 for the complete set.)_

> **Implemented (Sprint 4.10): the Shipping context owns the carrier shipment lifecycle** (labels, tracking
> history, delivery estimates, carrier communication). Fulfillment (§8 above) orchestrates the internal
> pick/pack flow and *requests* a shipment; Shipping executes it with the carrier. Shipping modifies no
> order/fulfillment, moves no stock, captures no payment, and calculates no price/tax/checkout total — it
> references Fulfillment/Carrier/Notifications through outbound ports only, and carrier integration is
> provider-agnostic.

| Event                                    | Description                | Payload (key fields)                       | Producer | Consumers                       | Priority | Retry    | Retention  |
| ---------------------------------------- | -------------------------- | ------------------------------------------ | -------- | ------------------------------- | -------- | -------- | ---------- |
| `shipping.shipment.created.v1`           | Carrier shipment opened    | shipment_id, fulfillment_ref, carrier, service | Shipping | Fulfillment, Notifications  | high     | std      | 7y-archive |
| `shipping.label.created.v1`              | Label purchased            | shipment_id, carrier, tracking_number      | Shipping | Notifications                   | normal   | extended | 7y-archive |
| `shipping.label.voided.v1`               | Label voided               | shipment_id, carrier                       | Shipping | Notifications                   | normal   | std      | 7y-archive |
| `shipping.carrier.accepted.v1`           | Carrier accepted shipment  | shipment_id, carrier                       | Shipping | Fulfillment, Notifications      | high     | std      | 7y-archive |
| `shipping.carrier.rejected.v1`           | Carrier rejected shipment  | shipment_id, carrier                       | Shipping | Fulfillment, Notifications      | high     | std      | 7y-archive |
| `shipping.tracking.updated.v1`           | Carrier tracking scan       | shipment_id, tracking_number, carrier      | Shipping | Notifications, Analytics        | normal   | none     | 13mo       |
| `shipping.shipment.in_transit.v1`        | In transit                 | shipment_id, tracking_number               | Shipping | Notifications, Analytics        | high     | std      | 7y-archive |
| `shipping.shipment.out_for_delivery.v1`  | Out for delivery           | shipment_id, tracking_number               | Shipping | Notifications                   | normal   | std      | 7y-archive |
| `shipping.shipment.delivered.v1`         | Delivered                  | shipment_id, delivered_at                  | Shipping | Fulfillment, Marketing, Analytics | high   | std      | 7y-archive |
| `shipping.shipment.delivery_failed.v1`   | Delivery attempt failed    | shipment_id, tracking_number               | Shipping | Fulfillment, Notifications      | high     | std      | 7y-archive |
| `shipping.shipment.returned.v1`          | Returned to sender         | shipment_id                                | Shipping | Fulfillment, Analytics          | high     | std      | 7y-archive |
| `shipping.shipment.closed.v1`            | Shipment closed            | shipment_id                                | Shipping | Fulfillment                     | normal   | std      | 7y-archive |

_(Also published under the same `shipping.shipment.<status>` convention: `cancelled`, `exception`, `retried`;
see the reconciliation table in §1.1 for the complete set of 15 canonical types.)_

> **Implemented (Sprint 4.11): the Returns context owns the RMA lifecycle** (inspection results, resolution
> decisions, return history, reasons, dispositions). Returns captures no refund, moves no stock, and modifies
> no order/shipment/fulfillment — it references those through outbound ports only: **Payments** for the refund
> request (retry-safe), **Inventory** for the restock of accepted items, **Shipping** to verify the return
> shipment, **Orders**/**Notifications** for reference. Finance consumes `returns.items.accepted` to reverse
> the sale + restock at cost (ADR-0024).

| Event                              | Description                     | Payload (key fields)                       | Producer | Consumers                        | Priority | Retry    | Retention  |
| ---------------------------------- | ------------------------------- | ------------------------------------------ | -------- | -------------------------------- | -------- | -------- | ---------- |
| `returns.request.created.v1`       | RMA opened                      | return_id, order_ref                       | Returns  | Notifications, Analytics         | high     | std      | 7y-archive |
| `returns.request.approved.v1`      | Return approved                 | return_id, order_ref                       | Returns  | Notifications, Orders            | high     | std      | 7y-archive |
| `returns.request.rejected.v1`      | Return rejected                 | return_id, order_ref                       | Returns  | Notifications                    | normal   | std      | 7y-archive |
| `returns.package.received.v1`      | Returned package received       | return_id, rma_number                      | Returns  | Notifications                    | high     | std      | 7y-archive |
| `returns.inspection.completed.v1`  | Items inspected                 | return_id                                  | Returns  | Analytics                        | normal   | std      | 7y-archive |
| `returns.items.accepted.v1`        | Items accepted                  | return_id, order_ref                       | Returns  | Finance, Inventory, Analytics    | high     | std      | 7y-archive |
| `returns.items.rejected.v1`        | Items rejected                  | return_id                                  | Returns  | Notifications                    | normal   | std      | 7y-archive |
| `returns.refund.requested.v1`      | Refund decided (via Payments)   | return_id, order_ref, refund_amount, currency | Returns | Payments, Finance, Analytics  | critical | extended | 7y-archive |
| `returns.replacement.requested.v1` | Replacement decided             | return_id, order_ref                       | Returns  | Fulfillment, Notifications       | high     | std      | 7y-archive |
| `returns.repair.requested.v1`      | Repair decided                  | return_id, order_ref                       | Returns  | Notifications                    | normal   | std      | 7y-archive |
| `returns.request.closed.v1`        | Return closed                   | return_id                                  | Returns  | Analytics                        | normal   | std      | 7y-archive |

_(Also published under the same `returns.request.<status>` convention: `rma_generated`; see the reconciliation
table in §1.1 for the complete set of 12 canonical types. Returns REQUESTS refunds — Payments owns the capture.)_

> **Implemented (Sprint 4.12): the Notifications context owns message orchestration + delivery** (the delivery
> lifecycle, delivery attempts/history, retry policy, template rendering and channel routing). Every context
> above that declared a `NotificationPort` is a *consumer* seam that Notifications backs. Notifications **sends
> nothing itself** — email/SMS/push/webhook leave only through outbound provider ports (`in_app` is internal);
> it never modifies orders/payments/shipping/returns/identity. No message body or contact PII is carried on the
> events (only refs + status). Idempotent creation, retry-safe delivery, replay-safe provider callbacks.

| Event                                     | Description                | Payload (key fields)                        | Producer      | Consumers            | Priority | Retry    | Retention |
| ----------------------------------------- | -------------------------- | ------------------------------------------- | ------------- | -------------------- | -------- | -------- | --------- |
| `notifications.notification.created.v1`   | Notification created       | notification_id, source_ref, channel        | Notifications | Analytics            | normal   | std      | 90d       |
| `notifications.notification.queued.v1`    | Queued for delivery        | notification_id, channel                     | Notifications | Analytics            | normal   | std      | 90d       |
| `notifications.notification.sent.v1`      | Handed to the provider     | notification_id, channel, attempts          | Notifications | Analytics            | high     | std      | 90d       |
| `notifications.notification.delivered.v1` | Provider confirmed delivery| notification_id, channel                     | Notifications | Analytics            | high     | std      | 90d       |
| `notifications.notification.failed.v1`    | Delivery attempt failed    | notification_id, channel, attempts          | Notifications | Analytics, Admin     | high     | std      | 90d       |
| `notifications.notification.retrying.v1`  | Retrying (fallback channel)| notification_id, channel, attempts          | Notifications | Analytics            | normal   | std      | 90d       |
| `notifications.notification.cancelled.v1` | Cancelled                  | notification_id                              | Notifications | Analytics            | low      | none     | 90d       |
| `notifications.notification.expired.v1`   | Expired before delivery    | notification_id                              | Notifications | Analytics            | normal   | none     | 90d       |
| `notifications.notification.dead_letter.v1` | Retry budget exhausted   | notification_id, attempts                    | Notifications | Analytics, Admin     | high     | none     | 1y        |

## 9. Marketing

| Event                               | Description             | Payload                    | Producer      | Consumers              | Priority | Retry | Retention  |
| ----------------------------------- | ----------------------- | -------------------------- | ------------- | ---------------------- | -------- | ----- | ---------- |
| `marketing.campaign.scheduled.v1`   | Campaign scheduled      | campaign_id, channel, at   | Marketing     | Automation             | normal   | std   | 30d        |
| `marketing.campaign.sent.v1`        | Campaign dispatched     | campaign_id, audience_size | Marketing     | Analytics              | high     | std   | 13mo       |
| `marketing.send.delivered.v1`       | Per-recipient delivered | send_id, recipient_hash    | Notifications | Marketing, Analytics   | normal   | none  | 13mo       |
| `marketing.send.opened.v1`          | Open                    | send_id                    | Notifications | Analytics, Attribution | low      | none  | 13mo       |
| `marketing.send.clicked.v1`         | Click                   | send_id, url               | Notifications | Analytics, Attribution | normal   | none  | 13mo       |
| `marketing.segment.updated.v1`      | Segment recomputed      | segment_id, size           | Marketing     | Reverse-ETL            | normal   | std   | 30d        |
| `marketing.consent.unsubscribed.v1` | Opt-out                 | customer_id, channel       | Marketing     | Notifications, Audit   | critical | std   | 7y-archive |

## 10. Automation

| Event                              | Description           | Payload                        | Producer              | Consumers            | Priority | Retry | Retention |
| ---------------------------------- | --------------------- | ------------------------------ | --------------------- | -------------------- | -------- | ----- | --------- |
| `automation.workflow.started.v1`   | Flow instance started | automation_id, run_id, trigger | Automation (Temporal) | Analytics            | normal   | std   | 30d       |
| `automation.step.completed.v1`     | Step done             | run_id, step                   | Automation            | Analytics            | low      | none  | 30d       |
| `automation.workflow.completed.v1` | Flow finished         | run_id, outcome                | Automation            | Analytics            | normal   | std   | 30d       |
| `automation.workflow.failed.v1`    | Flow errored          | run_id, error                  | Automation            | Observability, Admin | high     | std   | 30d       |

## 11. Analytics / attribution

| Event                                  | Description                       | Payload                        | Producer             | Consumers                | Priority | Retry    | Retention |
| -------------------------------------- | --------------------------------- | ------------------------------ | -------------------- | ------------------------ | -------- | -------- | --------- |
| `analytics.rollup.completed.v1`        | Aggregation batch done            | view, window                   | Analytics            | Admin dashboards         | low      | none     | 30d       |
| `attribution.journey.closed.v1`        | Journey closed on conversion      | journey_id, conversion_id      | Attribution          | Analytics, Marketing     | normal   | std      | 13mo      |
| `attribution.conversion.attributed.v1` | Credit computed                   | conversion_id, model, splits[] | Attribution          | Analytics, Reverse-ETL   | normal   | std      | 13mo      |
| `analytics.audience.synced.v1`         | Reverse-ETL push result           | segment_id, channel, status    | Analytics            | Marketing, Observability | normal   | extended | 30d       |
| `conversion.forwarded.v1`              | SST forward result (per platform) | dedup_id, platform, status     | Conversion forwarder | Observability, Analytics | high     | extended | 30d       |

## 12. Feed engine

| Event                          | Description                    | Payload                                   | Producer    | Consumers            | Priority | Retry    | Retention |
| ------------------------------ | ------------------------------ | ----------------------------------------- | ----------- | -------------------- | -------- | -------- | --------- |
| `feed.generation.started.v1`   | Build started                  | feed_id, channel, country                 | Feed engine | Monitoring           | low      | none     | 30d       |
| `feed.generation.completed.v1` | Snapshot built                 | feed_id, version, item_count, diagnostics | Feed engine | Sync, Monitoring     | normal   | std      | 30d       |
| `feed.sync.completed.v1`       | Channel sync ok                | feed_id, channel, pushed, version         | Feed engine | Health dashboard     | normal   | extended | 30d       |
| `feed.sync.failed.v1`          | Channel sync failed            | feed_id, channel, error                   | Feed engine | Observability, Admin | high     | extended | 30d       |
| `feed.item.disapproved.v1`     | Channel disapproval reconciled | feed_id, item_id, reason                  | Feed engine | Admin, Merchandising | normal   | std      | 30d       |

## 13. Admin (operator-originated; mirrored to audit)

| Event                          | Description               | Payload                                               | Producer                | Consumers                  | Priority | Retry | Retention  |
| ------------------------------ | ------------------------- | ----------------------------------------------------- | ----------------------- | -------------------------- | -------- | ----- | ---------- |
| `catalog.product.published.v1` | Product published         | product_id, actor_id                                  | Catalog (admin)         | Search, Feed engine, Cache | high     | std   | 30d        |
| `pricing.discount.created.v1`  | Discount created          | discount_id, actor_id                                 | Pricing (admin)         | Cache, Analytics           | normal   | std   | 30d        |
| `experiment.launched.v1`       | Experiment started        | experiment_id, actor_id                               | Experimentation (admin) | Flag SDK, Analytics        | high     | std   | 30d        |
| `feed.published.v1`            | Feed definition published | feed_id, actor_id                                     | Feed engine (admin)     | Feed engine                | normal   | std   | 30d        |
| `identity.user.invited.v1`     | Staff invited             | email, role, actor_id                                 | Identity (admin)        | Notifications, Audit       | normal   | std   | 7y-archive |
| `audit.entry.recorded.v1`      | Generic audit record      | actor, action, resource, before/after, policy_version | All (admin)             | Audit store (WORM)         | high     | std   | 7y-archive |

## 14. System

| Event                               | Description                        | Payload                            | Producer        | Consumers              | Priority | Retry | Retention |
| ----------------------------------- | ---------------------------------- | ---------------------------------- | --------------- | ---------------------- | -------- | ----- | --------- |
| `system.outbox.published.v1`        | Outbox→broker confirmation         | source_table, row_id               | Debezium        | (internal)             | low      | none  | 30d       |
| `system.dlq.message_added.v1`       | Message dead-lettered              | topic, reason, event_id            | Any consumer    | Observability, On-call | critical | std   | 30d       |
| `system.job.failed.v1`              | Background job failed              | job, run_id, error                 | Any worker      | Observability          | high     | std   | 30d       |
| `system.cache.purge_requested.v1`   | Cache invalidation                 | surrogate_keys[]                   | Any context     | Cache/CDN              | high     | std   | compacted |
| `experiment.assignment.recorded.v1` | Variant assigned                   | experiment_id, subject_id, variant | Experimentation | Analytics              | normal   | none  | 13mo      |
| `experiment.exposure.logged.v1`     | Variant exposed (tie to [16]/[21]) | experiment_id, subject_id, variant | Experimentation | Analytics              | normal   | none  | 13mo      |

## Requires ADR to change

- Topic naming, delivery guarantees, or the priority/retry/retention key definitions in §1.
- Adding an event area, or changing the retention class of financial/audit events (7y-archive).
