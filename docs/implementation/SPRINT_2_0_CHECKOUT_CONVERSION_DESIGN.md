# Sprint 2.0 — Checkout & Conversion Platform — Design

> **Status: DESIGN (design only) — 2026-07-10. No code, no infrastructure.** Recorded by **D-057**.
>
> **No new bounded context.** The Checkout & Conversion Platform maps entirely onto existing
> arch-03 contexts, additively — this is a cross-cutting **configuration + conversion** layer, with
> **Checkout** as the primary owner:
> - **Checkout** (arch 03 "checkout sessions, flow definitions"; `checkout.checkout_session.*`) —
>   modes, sections, one-page flow, field autosave/recovery, session lifecycle. *Primary owner.*
> - **Content/CMS** (**ADR-0014**) — presentation: sticky cart, cart drawer, button text/color, block
>   order/placement, trust-badge placement (page-builder blocks + StorefrontSettings).
> - **Payments** (**ADR-0012** `PaymentProvider` port) — express checkout + payment provider contracts.
> - **Identity** — consent (`ConsentRecord`/`identity.consent.changed`) + lead capture (prospect).
> - **Cart** — abandonment (`cart.cart.abandoned`); **Marketing + Notifications** — recovery
>   automation + delivery (future); **Promotions/Pricing** (**D-056**) — coupon/gift-card sections;
>   **Recommendations** (**D-055**) — checkout upsell suggestions; **Experimentation** (**ADR-0014**) —
>   A/B of everything; **Orders** — shipment execution (`orders.shipment.*`); **Integration Hub** —
>   payment/shipping carrier connectors (growth/03).
>
> **Grounding:** arch 03, doc 20 (checkout/cart/payments/identity/shipping event ownership), ADR-0012
> (purchase saga + PaymentProvider), ADR-0013/0014/0015/0016, D-055/D-056, growth/03 (integrations),
> growth/07 (commerce modules), arch 16 (tracking), arch 21 (experimentation). Contracts respected.
>
> **Guardrails:** additive only; **Feature-Flags public API untouched** (features gated via
> Experimentation flags — ADR-0014, targeting reserved not implemented); tenant-aware + PII-free
> outbox events (ADR-0003/0004/0006); PII-isolated checkout fields (ADR-0008/arch 03 §3); tenancy +
> version (ADR-0008); RouteDefinitions (D-047); no runtime/Docker/K8s/infra change. Every feature is
> **ON/OFF + A/B + schedulable** by construction (no hardcoded behavior).

---

## 1. Architecture

A merchant-authored `CheckoutConfiguration` (versioned, templated, A/B-bound) drives a runtime
`CheckoutSession` that autosaves every field and, on completion, hands off to the **purchase saga**
(ADR-0012). Presentation is Content blocks; payment/shipping are provider ports; recovery is
Cart→Marketing→Notifications.

```mermaid
flowchart LR
  CFG[(CheckoutConfiguration\nmode, sections, upsells, express, sticky/drawer refs)] -->|resolve variant| EXP[Experimentation]
  EXP --> SESS[CheckoutSession runtime]
  CART[(Cart projection)] --> SESS
  SESS -->|autosave fields| STORE[(Session store: Redis live + Postgres)]
  SESS -->|lead capture| ID[Identity - Lead/Consent]
  SESS -->|quote| SHIP[[ShippingProvider ports - Integration Hub]]
  SESS -->|quote| PAY[[PaymentProvider ports - Payments]]
  PROMO[Promotions - coupons/gift cards] --> SESS
  REC[Recommendations - upsells] --> SESS
  SESS -->|complete| SAGA[Purchase saga ADR-0012 -> Orders + Payments]
  SESS -. inactivity .-> AB[cart/checkout abandoned]
  AB --> MKT[Marketing automation] --> NOTIF[Notifications: WhatsApp/SMS/Email]
  SESS -. funnel/field/upsell/lead .-> TRK[(Tracking pipeline - arch 16)]
  CONTENT[Content/CMS: sticky cart, drawer, buttons, trust, block order] --> SESS
```

## 2. Context placement (every feature → existing context)

| Feature (req §) | Owner | Additive to |
|---|---|---|
| Checkout modes (§1), sections (§4), one-page (§5) | **Checkout** | `CheckoutConfiguration` / flow definitions (ADR-0014) |
| Field autosave / recovery (§8), lead capture persistence (§15) | **Checkout** (session) + **Identity** (lead) | `CheckoutSession`, Identity Lead |
| Sticky cart (§2), cart drawer (§3), button text/color, block order, trust placement (§4/§6) | **Content/CMS** | StorefrontSettings + blocks (ADR-0014) |
| Checkout upsells (§6) | **Content** (blocks) + **Recommendations** (§accessories/cross-sell/bundles) + **Promotions** (warranty/insurance/gift-wrap as offers) | ADR-0014 / D-055 / D-056 |
| Express checkout (§7) + payment providers (§13) | **Payments** | `PaymentProvider` port (ADR-0012) |
| Consent (§10) | **Identity** | `ConsentRecord` / `ConsentScope` |
| Abandoned checkout (§9) | **Cart** (detect) → **Marketing** (automation) → **Notifications** (send) | `cart.cart.abandoned` + future automation |
| Shipping providers (§11), shipping rules (§12) | **Integration Hub** (carrier connectors) + **Rule Engine** (rules) + **Orders** (shipment); **Checkout** (method selection) | growth/03 §3.5, platform/02, `orders.shipment.*` |
| Checkout experiments (§14) | **Experimentation** | `experiment_handle` (ADR-0014) |
| Recovery tracking (§16), funnel/upsell/field events (§17) | **Tracking / Analytics** | arch 16 pipeline |

**Why no new context:** every responsibility has an owner (arch 03 + prior ADRs); this is additive
configuration + a runtime session extension. Shipping is the only thin area — carriers are
Integration-Hub connectors and execution is Orders/future-**Fulfillment** (doc 22); this sprint designs
**shipping provider ports only** (no new context).

## 3. Aggregates

Roots carry `tenantId` + `version` (ADR-0008); cross-context refs bare ids (ADR-0001).

| Aggregate | Context | Purpose | Key fields |
|---|---|---|---|
| **CheckoutConfiguration** _(new)_ | Checkout | merchant checkout config/template (everything toggleable) | `mode` (`CheckoutMode`), `sections` (`SectionConfig[]`), `upsellSlots` (`UpsellSlot[]`), `express` (`ExpressProvider[]`), `stickyCartRef`/`drawerRef`/`buttonConfig` (Content), `status`, `schedule`, `experimentHandle?`, versioned |
| **CheckoutSession** _(extend existing)_ | Checkout | runtime session with field autosave + recovery | `configRef`, `cartRef`, `fieldState` (`FieldState` — autosaved), `shippingSelection`, `paymentSelection`, `expressSelection`, `leadRef?`, `consent` (`ConsentSelection`), `recoveryToken`, `status` (`CheckoutStatus`) |
| **CheckoutTemplate** _(new)_ | Checkout | reusable named config for duplicate/import/export | `name`, `configSnapshot`, `scope` |
| **Lead** _(new)_ | Identity | prospect captured pre-purchase | `email?`/`phone?`/`name?`/`city?`, `cartRef?`, `consent`, `source` |

Recovery config + abandonment timing live on `CheckoutConfiguration.recovery` (`RecoveryConfig`);
abandonment *detection* reuses Cart; automation/timing is Marketing (future).

- **Invariants:** `mode` valid; `sections` positions unique + required-sections present per mode;
  a `disabled`/expired config never serves; `CheckoutSession` autosave is idempotent per field;
  completion only from a valid session; consent categories valid (Identity).

## 4. Value objects

`CheckoutMode` (one_page, multi_step, accordion, popup, slide, embedded) · `SectionConfig`
(`SectionType` + enable/required/collapsed/expanded/order) · `SectionType` (customer_info,
shipping_address, billing_address, shipping_method, payment, order_notes, coupon, gift_card,
order_summary, upsells, trust_badges, invoice_data, tax_number) · `StickyCartConfig` (mode ∈
{bottom_bar, floating, side_cart, popup, hidden, always_visible, scroll_trigger, exit_intent} + device ∈
{desktop, mobile, both}) · `CartDrawerConfig` (right, left, bottom, center_popup, fullscreen_mobile,
disabled) · `ButtonConfig` (text, color) · `UpsellSlot` (kind ∈ {warranty, insurance, accessories,
cross_sell, bundle, gift_wrap, premium_shipping, priority_handling, donation, tip} + position + enable +
`experimentHandle?`) · `TrustBadgeConfig` · `ExpressProvider` (apple_pay, google_pay, paypal, amazon_pay,
shop_pay) · `FieldState` (autosaved partial — phone/email/name/address/coupon/notes/selections) ·
`RecoveryConfig` (channels ∈ {phone, email, whatsapp, both} + timing windows {5m, 30m, 2h, 24h}) ·
`ConsentSelection` (whatsapp, sms, email, marketing, privacy) · `ShippingMethod` · `PaymentMethod` ·
`CheckoutStatus` (started, in_progress, abandoned, recovered, completed, failed) · `RecoveryToken`.

## 5. Entities

`CheckoutLineItem` (cart snapshot), `AppliedUpsell` (accepted upsell + price), `SelectedShipping`
(method + carrier + rate), `SelectedPayment` (provider + method), `SectionInstance` (runtime section
state). Children of `CheckoutSession`/`CheckoutConfiguration`.

## 6. Repositories (ports)

`CheckoutConfigurationRepository`, `CheckoutSessionRepository` (live in Redis + durable Postgres per
arch 03), `CheckoutTemplateRepository`, `LeadRepository` (Identity). Platform contract: optional `tx`
(ADR-0003), same-tx outbox, version-checked; session autosave is idempotent/high-frequency (Redis-first).

## 7. Application services & provider ports

- **Config commands (admin):** `CreateCheckoutConfiguration`, `Update`, `Enable`/`Disable`, `Schedule`,
  `Preview`, `Duplicate`, `Import`/`Export`, `SaveAsTemplate` (§18 — everything toggleable/schedulable/
  A/B-able/templated).
- **Session (runtime, storefront-facing — transport deferred):** `StartCheckout`, `AutosaveField`
  (idempotent, persists immediately — §8), `SelectShipping`, `SelectPayment`, `ApplyCoupon`/`GiftCard`
  (delegates to Promotions/Pricing), `AcceptUpsell`/`RejectUpsell`, `CaptureLead` (delegates to Identity
  — §15), `RecordConsent` (delegates to Identity — §10), `CompleteCheckout` (hands to the purchase saga,
  ADR-0012).
- **Provider ports (interfaces only — no OAuth/HTTP/SDK, deferred to Integration Hub):**
  - **`PaymentProvider`** (extend ADR-0012): Paymob, Fawry, PayTabs, Moyasar, Stripe, Checkout.com,
    PayPal, cash_on_delivery, bank_transfer + express wallets (Apple/Google/Amazon/Shop Pay).
  - **`ShippingProvider`** (new): Bosta, Mylerz, OTO, ShipBlu, Roboost, Middle East Courier, Aramex,
    DHL, FedEx, UPS, Egypt Post — `quote(address, parcel) → rates`, `createLabel`, `track`. Carrier
    connectors are Integration-Hub adapters; shipment creation is Orders.
  - **`ExpressCheckoutProvider`** — wallet session/token contracts.
- **Shipping rules (§12):** owned via the **Rule Engine** (platform/02 §3 "Shipping" domain) —
  free/price/weight/city/governorate/country/product/category/brand/coupon/customer-group → method +
  rate. Evaluated at `SelectShipping`; not duplicated.

## 8. Domain events + tracking split (§17)

**Domain events (outbox — proper ownership):**

| Requested | Designed | Owner |
|---|---|---|
| `checkout.started` | `checkout.checkout_session.started` | Checkout |
| `checkout.completed` | `checkout.checkout_session.completed` (exists) | Checkout |
| `checkout.abandoned` | `checkout.checkout_session.abandoned` | Checkout (distinct from `cart.cart.abandoned`) |
| `checkout.recovered` | `checkout.checkout_session.recovered` | Checkout |
| `lead.captured` | `identity.lead.captured` | Identity |
| (consent) | `identity.consent.changed` (exists) | Identity |

**Tracking events (arch 16 pipeline — high-volume funnel/behavioral, NOT domain outbox):**
`checkout_started`, `checkout_step_completed`, `checkout_field_saved`, `shipping_method_selected`,
`payment_method_selected`, `upsell_accepted`, `upsell_rejected`, `lead_captured`. The requested
`checkout.step.completed` / `checkout.field.saved` / `shipping.selected` / `payment.selected` /
`upsell.accepted|rejected` are **corrected to tracking events** (they drive the funnel/recovery
analytics — §16 — not domain state). Config mutations emit `audit.entry.recorded` (WORM).

## 9. Read / write boundaries

- **Reads (read-only projections / ports):** Cart (contents), Catalog (upsell products), Pricing/
  Promotions (prices, coupons, gift cards), Recommendations (upsell suggestions), Content (presentation
  config), Inventory (availability), Identity (customer/consent), shipping/payment provider **quotes**.
- **Writes:** `CheckoutConfiguration`, `CheckoutSession`, `CheckoutTemplate` + outbox; **Identity Lead/
  Consent via Identity's own commands** (never writes Identity tables directly). **Never mutates Cart/
  Catalog/Pricing/Orders/Payments** — completion drives the **purchase saga** (ADR-0012), which creates
  Order + PaymentIntent. Field autosave writes only session state.

## 10. Database additions (additive, per owning context)

- **`checkout` schema:** `checkout_configurations`, `checkout_sessions` (+ `field_state`, `selections`
  — Redis live + Postgres durable), `checkout_templates`, `upsell_slots`, `section_configs`. Session
  fields holding PII (email/phone/address) are PII-classified (arch 03 §3, redaction/consent-gated).
- **`identity` (additive):** `leads` (prospect capture) — or a `Customer` prospect flag.
- **`cms` (additive, ADR-0014):** sticky-cart / drawer / button / trust presentation settings.
- **`payments` (additive):** provider registry (ports). **Rule Engine:** shipping rule sets in the
  owning module's store. All: `tenant_id` + tenant-led uniques + `version` + timestamps (ADR-0008);
  **no cross-context FKs** (D-002); expand-only; DDL later, **not now**.

## 11. API surface

- **Admin config (RouteDefinitions + AdminGuard, `checkout:configure`/`checkout:read`):** CRUD +
  enable/disable/schedule/preview/duplicate/import/export/templates for checkout configuration,
  sections, upsells, sticky-cart/drawer/button/trust (Content), express toggles. Bind to existing
  frozen checkout/admin screens; net-new controls → UI approval.
- **Storefront runtime (transport deferred):** start / autosave-field / select-shipping / select-payment
  / apply-coupon / accept-upsell / capture-lead / record-consent / complete — tenant-scoped, rate-
  limited, idempotent (D-047 pipeline). Not admin routes.

## 12. Risks

1. **Cross-cutting sprawl** (10+ contexts). *Mitigation:* Checkout owns config + session; everything
   else is a clean additive extension of its existing owner — no logic duplicated.
2. **Never mutate Cart/Orders/Payments/Catalog.** *Mitigation:* read-only projections + delegate to
   Identity/Promotions/saga; arch fitness rules forbid cross-context writes.
3. **PII in autosaved fields** (email/phone/address before purchase). *Mitigation:* PII classification
   (arch 03 §3), consent-gated lead capture, redaction in logs (ADR-0006), retention caps.
4. **Autosave volume / hot path.** *Mitigation:* Redis-first session store, idempotent field writes,
   funnel signals as tracking events not outbox.
5. **Shipping ownership is thin** (no Shipping context). *Mitigation:* provider ports + Rule Engine
   rules + Orders shipment now; a dedicated **Fulfillment/Shipping** context (doc 22) is the future
   home — via ADR when built.
6. **Payment/express provider integration** needs OAuth/HTTP. *Mitigation:* ports only; Integration Hub
   + saga (ADR-0012) own execution — deferred.
7. **Recovery automation** spans Cart/Marketing/Notifications. *Mitigation:* detection (Checkout/Cart)
   now; automation/timing/delivery are Marketing/Notifications — future.
8. **Infra reality:** Redis/Postgres/Temporal need the Docker host; milestones inherit that gate.

## 13. ADR impact

**None new.** Every piece is additive to a context already sanctioned by arch 03 + ADR-0012/0013/0014/
0015/0016 (Checkout/Content/Payments/Identity/Cart/Marketing/Promotions/Recommendations/Experimentation/
Orders). The `PaymentProvider` port (ADR-0012) is extended additively (new providers), not changed.
**Shipping provider ports** are new contracts but land in the Integration-Hub/Orders/future-Fulfillment
space — **if** a dedicated Shipping/Fulfillment context is later stood up, that needs its own ADR
(doc 22 already names Fulfillment). No Feature-Flags API change (features gate via Experimentation).

## 14. Decision-log updates

**New D-057** (recorded): the Checkout & Conversion Platform as additive extensions across existing
contexts (Checkout primary — `CheckoutConfiguration` + extended `CheckoutSession` with field autosave/
recovery); presentation in Content (ADR-0014); payment/express + shipping **provider ports** (ADR-0012 +
new `ShippingProvider`); consent + lead capture delegate to Identity; abandonment→recovery via Cart→
Marketing→Notifications; upsells via Content+Recommendations+Promotions; A/B via Experimentation;
**event ownership corrected** (`checkout.checkout_session.*` / `identity.lead.captured` domain vs
`checkout_*`/`upsell_*`/`lead_captured` tracking); completion drives the purchase saga (ADR-0012).

## 15. Sprint roadmap (milestones — later, approved build sprint)

M0 this design + D-057 (done). Then: **M1** Checkout domain (`CheckoutConfiguration`, extended
`CheckoutSession` with autosave/recovery, `CheckoutTemplate`, VOs, entities, events, provider ports) —
pure/offline-testable; **M2** application services (config CRUD/schedule/preview/duplicate/import-export
+ session start/autosave/select/complete + Identity lead/consent delegation) + translator; **M3**
persistence (`checkout` schema + Redis session store + Postgres + migration + repos); **M4** admin APIs
+ Content presentation settings + Experimentation binding + Promotions/Recommendations upsell wiring +
purchase-saga completion; **deferred** — payment/shipping provider adapters + OAuth (Integration Hub),
abandonment recovery automation (Marketing/Notifications), recovery analytics read models, storefront
render.

## 16. Future extensions (§19)

Split shipping, multiple addresses, subscriptions, installments, marketplace checkout, pickup points /
store pickup / locker pickup, scheduled delivery — each additive: pickup/locker as `ShippingMethod`
variants + provider ports; subscriptions/installments as Payments + Orders extensions (own ADRs);
marketplace checkout as a multi-seller Orders/Checkout extension; a dedicated **Fulfillment/Shipping**
context (doc 22) when carrier execution matures. AI-assisted checkout optimization (layout/upsell) via
Experimentation + Catalog-Intelligence-style read models (proposes only).

---

## Requirements → design index

| Req | Where | Req | Where |
|---|---|---|---|
| §1 Modes | §4 CheckoutMode | §11 Shipping providers | §7 ShippingProvider port |
| §2 Sticky cart | §4 StickyCartConfig (Content) | §12 Shipping rules | §7 Rule Engine |
| §3 Cart drawer | §4 CartDrawerConfig (Content) | §13 Payment providers | §7 PaymentProvider (ADR-0012) |
| §4 Sections | §4 SectionConfig | §14 Experiments | §3 experimentHandle (ADR-0014) |
| §5 One-page | §3/§4 CheckoutMode=one_page | §15 Lead capture | §3 Lead (Identity) + §7 CaptureLead |
| §6 Checkout upsells | §4 UpsellSlot + Rec/Promo | §16 Recovery tracking | §8 tracking events |
| §7 Express | §4 ExpressProvider + §7 port | §17 Events | §8 |
| §8 Recovery/autosave | §3 CheckoutSession.fieldState | §18 Admin | §11 |
| §9 Abandoned | §8 abandoned event → Marketing | §19 Future | §16 |
| §10 Consent | §4 ConsentSelection → Identity | | |

---

## STOP — awaiting approval

Design only. Deliverables: this **design doc** + **D-057** (ledger); **no new ADR/context** (additive
across existing contexts per instruction). **No code, no migrations, no infrastructure.** On approval I
will start at **M1 (Checkout config + session domain)** — pure, offline-testable, additive-only —
reporting the provider-adapter (Integration Hub), recovery-automation (Marketing/Notifications), and
read-model/infra (G-8, Redis, Temporal) dependencies honestly.
