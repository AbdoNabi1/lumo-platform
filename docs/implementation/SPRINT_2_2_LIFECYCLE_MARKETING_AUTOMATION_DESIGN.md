# Sprint 2.2 — Customer Lifecycle & Marketing Automation Platform — Design

> **Status: DESIGN (design only) — 2026-07-10. No code, no infrastructure.** Recorded by **D-059**.
>
> **No new bounded context.** The platform is already contracted end-to-end; the primary owners are:
> - **Workflow/Automation** (platform/01 — a dedicated Temporal-backed context that "extends arch 08's
>   automation"): the **visual journey builder** — triggers, conditions, delays, splits, actions, loops,
>   versioning, draft/publish/archive (§3–§6, §19, §21). *Journey engine owner.*
> - **Marketing** (arch 08/03/19): segments, audiences, campaigns, lifecycle stages/definitions,
>   channel-typed sends, consent gate (§1, §2, §12, §13). *Lifecycle/segment/campaign owner.*
> - **Notifications** (arch 03/08 §3): `MessageChannel` adapters + delivery/engagement ledger — email,
>   WhatsApp, SMS, push (§7, §9–§11).
> - **Customer 360** (platform/03): lifecycle stage compute, segments, unified timeline, audiences,
>   lifetime metrics (§1, §2, §12, §18). **Customer data comes ONLY from here (CDP)** — core principle.
> - **Identity** (consent §17), **Experimentation** (A/B/holdout §16), **Attribution** (§14),
>   **Analytics** (§20 ClickHouse), **Integration Hub** (§23 providers), **Promotions** (create-coupon
>   action), **Checkout** (Sprint 2.0 lead capture §8), **Tracking/CDP** (Sprint 2.1 source events).
>
> **Grounding:** platform/01 (workflow engine), arch 08 (marketing core), arch 03/16/17/19/20,
> platform/02 (rule engine — conditions), platform/03 (Customer 360), growth/03/06/10, ADR-0012 (Temporal
> saga precedent), ADR-0014/0016, D-055/D-056/D-057/D-058. Nothing contradicted.
>
> **Guardrails:** additive only; **automations never modify source contexts** (orchestrate via public
> APIs/events — platform/01 §3); **customer data only from the CDP**; consent-gated + child-excluded
> (arch 08 §6, arch 14); tenant-aware (ADR-0008); Feature-Flags public API untouched (each trigger/
> action/journey flaggable via Experimentation); RouteDefinitions (D-047); no runtime/Docker/K8s/infra
> change.

---

## 1. Architecture

Event-driven: CDP + domain events fire triggers → the durable (Temporal) workflow engine runs a
versioned journey → action adapters call other contexts' public APIs (Notifications send, Promotions
coupon, Marketing segment) → engagement + attribution flow back to Analytics/Customer-360.

```mermaid
flowchart LR
  CDP[(CDP + domain events - Sprint 2.1)] --> TRIG[Trigger matcher]
  SCH[Scheduler] & WH[Webhook] --> TRIG
  TRIG --> ENG[Workflow engine - Temporal, versioned definition]
  RULE[Rule Engine - conditions] --> ENG
  ENG --> ACT[Action adapters]
  ACT --> NOTIF[Notifications: Email/WhatsApp/SMS/Push]
  ACT --> PROMO[Promotions: create coupon]
  ACT --> SEG[Marketing: assign/remove segment, tag]
  ACT --> INTG[[Integration Hub: CRM/Webhook/Zapier]]
  NOTIF --> LEDGER[(Send + engagement ledger)]
  LEDGER --> ATTR[Attribution] --> AN[Analytics] --> C360[Customer 360]
  CONSENT[Identity consent gate] -. gates .-> ACT
  EXP[Experimentation: A/B / holdout] -. variant .-> ENG
```

## 2. Bounded-context placement (every section → existing owner)

| § | Feature | Owner |
|---|---|---|
| 1 | Customer lifecycle stages | **Customer 360** (compute) + **Marketing** (definitions) |
| 2 | Customer segments (dynamic/static/rule/event) | **Marketing** segments (arch 19) + Customer 360 |
| 3 | Journey builder (nodes/versioning/draft/publish) | **Workflow/Automation** (platform/01) |
| 4 | Triggers | **Workflow** trigger matcher (over CDP + domain events, platform/01 §2.1) |
| 5 | Conditions | **Workflow** + **Rule Engine** (platform/02) |
| 6 | Actions | **Workflow** adapters → Notifications/Marketing/Promotions/Integration Hub |
| 7,9,10,11 | WhatsApp / Email / SMS / Push automation | **Notifications** (`MessageChannel` adapters) + **Workflow** journeys |
| 8 | Lead recovery | **Checkout** capture (Sprint 2.0) + **Workflow** journey + **Notifications** |
| 12 | Audience builder (nested AND/OR/NOT, saved, preview, size) | **Marketing** audiences + **Rule Engine** + Customer 360 |
| 13 | Campaign management | **Marketing** campaigns (`marketing.campaign.*`) |
| 14 | Attribution | **Attribution** (arch 17) |
| 15 | AI marketing assistant | ports/future (proposes only, growth/10) |
| 16 | Experimentation (A/B/holdout) | **Experimentation** (ADR-0014) |
| 17 | Consent | **Identity** (ConsentRecord) + Marketing gate |
| 18 | Customer timeline | **Customer 360** (platform/03 §2.1) read-model |
| 19 | Automation health | **Workflow** ops read model (Event-Health-Center pattern) |
| 20 | Analytics | **Analytics** (ClickHouse) + `marketing.send.*` |
| 21 | Admin | Workflow + Marketing admin surfaces (net-new → UI approval) |
| 22 | Multi-store | tenant-aware (ADR-0008) + journey/campaign scope + locale variants |
| 23 | Providers | **Integration Hub** + Notifications `MessageChannel` ports |

**Why no new context:** the Workflow/Automation context (platform/01) + Marketing (arch 08) already
own this, with everything else reused. Both are spec-contracted (platform/01 extends arch 08) — like
the Feed engine (doc 18) and Customer 360 (platform/03) — so **no new ADR** (reuse per instruction).

## 3. Aggregates (additive, per owning context)

Roots carry `tenantId` + `version` (ADR-0008); refs bare ids (ADR-0001).

| Aggregate | Context | Purpose |
|---|---|---|
| **WorkflowDefinition** _(versioned, platform/01 §17)_ | Workflow | §3 — the journey: nodes (trigger/condition/delay/split/goal/action/exit/loop), draft/publish/archive |
| **WorkflowRun** _(Temporal-backed)_ | Workflow | a running journey instance: run state, run-steps, variables, per-entity dedup/cooldown (loop prevention) |
| **Segment** | Marketing | §2 — definition (rule DSL over CDP/identity read models), kind (dynamic/static/rule/event) |
| **Audience** | Marketing | §12 — reusable, saved, nested (AND/OR/NOT) segments; preview + size estimate |
| **Campaign** | Marketing | §13 — channel-typed send, lifecycle (draft→scheduled→running→paused→completed→archived), metrics |
| **LifecycleStageDefinition** | Marketing | §1 — merchant-customizable stage definitions |
| **CustomerProfile / Timeline** _(read model, extend Sprint 2.1)_ | Customer 360 | §1/§2/§18 — lifecycle stage, segment membership, unified timeline, lifetime metrics |
| **ConsentRecord** _(extend)_ | Identity | §17 — email/sms/whatsapp/push/marketing/analytics + GDPR/CCPA |
| **DeliveryRecord / EngagementLedger** _(append-only)_ | Notifications | §20 — per-recipient sent/delivered/opened/clicked/converted |

## 4. Value objects

`WorkflowNode` (trigger, condition, delay, split, goal, action, exit, loop) · `TriggerType` (§4 — the
full catalog: product_viewed, add_to_cart, checkout_started, checkout_abandoned, purchase, refund,
lead_captured, coupon_redeemed, order_delivered, customer_created, segment_entered/left, manual,
webhook, scheduled, ai-future) · `ConditionExpr` (**reuses Rule Engine AST** — §5: customer/segment/
geo/product/cart-value/LTV/AOV/consent/feature-flag/experiment-variant) · `ActionType` (§6 — send_email/
whatsapp/sms/push, create_coupon, assign/remove_segment, tag_customer, create_task, call_webhook,
sync_crm, wait, exit, ai-future) · `Channel` (email, whatsapp, sms, web_push, mobile_push) ·
`JourneyStatus` (draft, published, archived) · `RunStatus` (running, waiting, completed, failed,
retrying, blocked, exited) · `SegmentKind` (dynamic, static, rule_based, event_based) ·
`CampaignStatus` (draft, scheduled, running, paused, completed, archived) · `LifecycleStage` (visitor,
lead, prospect, customer, returning, vip, loyal, churn_risk, lost) · `ConsentTier` · `AutomationHealth`
(§19 — healthy, paused, failed, waiting, retrying, blocked, rate_limited, consent_blocked,
destination_error) · `Cooldown` / `DedupKey` (loop prevention) · `MarketScope` (store/country/language/
currency variants — §22).

## 5. Entities

`RunStep` (per-node execution + input/output), `Approval` (human task, platform/01 §33),
`SegmentMember` (computed), `CampaignVariant` (A/B), `Send` (per-recipient), `TimelineEntry`
(Customer 360). Children of the above.

## 6. Repositories (ports)

`WorkflowDefinitionRepository` (versioned), `WorkflowRunRepository` (Temporal-owned execution + mirror),
`SegmentRepository`, `AudienceRepository`, `CampaignRepository`, `LifecycleStageDefinitionRepository`,
`ConsentRepository` (Identity), `EngagementLedgerRepository` (append-only, Notifications). Segment
membership + timeline are **Customer 360 / analytics read models** (query ports). Platform contract:
optional `tx` (ADR-0003), same-tx outbox, version-checked.

## 7. Application services & ports

- **Workflow (platform/01):** `TriggerMatcher` (subscribes to CDP + domain events — §4), `ConditionEvaluator`
  (via Rule Engine — §5), `ActionDispatcher` (to adapters — §6), `DelayScheduler` (Temporal timers),
  `LoopGuard` (cycle detection + per-entity cooldown/dedup — platform/01 §21). Commands: `CreateJourney`,
  `Publish`/`Archive`, `Pause`/`Resume`, `Duplicate`, `Version`, `Preview`, `Import`/`Export`,
  `CloneBetweenStores` (§22), `RetryFailedStep` (§21).
- **Marketing:** `DefineSegment`/`BuildAudience` (Rule-Engine DSL, size estimate), `CreateCampaign` +
  lifecycle, `DefineLifecycleStage`.
- **Notifications `MessageChannel` ports (interfaces only — arch 08 §3, no SDK/HTTP):** Email
  (SendGrid/Mailgun/Resend/Postmark), WhatsApp (Cloud API / Twilio / MessageBird / Infobip — **approved
  templates only**), SMS (Twilio), Push (FCM/web-push). Realized as Integration-Hub adapters (§23).
- **Lead recovery (§8):** the "save the moment any identifying field is entered" is **Checkout** field
  autosave + `identity.lead.captured` (Sprint 2.0/D-057); a **Workflow** lead-recovery journey triggers
  on `identity.lead.captured` / `checkout.checkout_session.abandoned` → consent-validated Notifications
  (WhatsApp-first). Partial/complete lead + recovery state modeled on the Checkout `Lead` + journey run.
- **Consent gate:** every send checks Identity consent + suppression before dispatch (arch 08 §6);
  ad/marketing consent denial blocks the send (recorded as `consent_blocked` health).
- **AI ports (§15, future):** `AiMarketingAdvisor` (suggest journeys/segments/campaigns/timing/coupons/
  subject lines/WhatsApp messages/recovery opportunities) — **proposes only, merchant approves, never
  auto-publishes** (platform/01 §2.2 AI node + growth/10).

## 8. Domain events + tracking/engagement split

**Domain/ops events (outbox, tenant-aware, PII-free):**

| Event | Producer |
|---|---|
| `workflow.definition.published` / `.archived` | Workflow |
| `workflow.run.started` / `.completed` / `.failed` | Workflow |
| `marketing.segment.updated` (exists), `marketing.audience.updated` | Marketing |
| `marketing.campaign.scheduled` / `.sent` (exist) | Marketing |
| `marketing.consent.unsubscribed` (exists) / `identity.consent.changed` (exists) | Marketing / Identity |
| `customer_360.lifecycle_stage.changed` | Customer 360 (segment/journey consumers) |

**Engagement + behavioral stay in the pipeline** (arch 16 / doc 20): `marketing.send.delivered` /
`.opened` / `.clicked` (Notifications producer), and tracking events. Journeys **consume** these +
CDP triggers; they are **not** re-emitted as bespoke automation events. Every definition change/publish/
run-start/approval → `audit.entry.recorded` (WORM, platform/01 §8).

## 9. Read / write boundaries

- **Reads:** **only the CDP + domain/tracking events** (core principle) — Customer 360 profiles/segments/
  timeline, Attribution, Analytics read models, Identity consent. No direct source-context reads.
- **Writes:** only Workflow (definitions/runs), Marketing (segments/audiences/campaigns/lifecycle defs),
  Notifications (engagement ledger) + outbox. **Automations never modify source contexts** — actions
  orchestrate via public APIs/events (create-coupon → Promotions; tag/segment → Marketing/Identity API;
  no workflow exceeds the author's permission ceiling — platform/01 §3/§12).

## 10. Database additions (additive, per context)

- **`workflow` schema:** `workflow_definitions` (+versions), `workflow_runs`, `run_steps`, `approvals`,
  `variables` (execution state owned by **Temporal**, mirrored to ClickHouse for analytics — platform/01 §4).
- **`marketing` schema:** `segments`, `audiences`, `campaigns` (+variants), `lifecycle_stage_definitions`,
  `sends`/`engagement_ledger` (append-only). **Customer 360 / Analytics:** lifecycle/segment/timeline
  read models (ClickHouse). **Identity (additive):** consent scopes. All tenant-scoped; **no
  cross-context FKs** (D-002); expand-only; DDL later, **not now**.

## 11. API surface

- **Admin (RouteDefinitions + AdminGuard; `workflow:author/publish/approve`, `marketing:manage`,
  `marketing:read`; step-up for destructive actions — platform/01 §7):** journey CRUD/version/publish/
  archive/pause/resume/preview/export/import/clone/enable/disable/health/retry (§21); segment/audience/
  campaign management; consent management. Net-new **node editor** + **audience builder** surfaces →
  **UI approval** (platform/01, arch 08).
- **Runtime:** trigger ingestion is event-driven (no hot-path route); webhook trigger endpoint
  (signature-verified, D-047). Customer timeline via Customer 360 read APIs (field-scoped, audited).

## 12. Risks

1. **Runaway loops / infinite trigger cycles** (action re-triggers journey). *Mitigation:* loop bounds,
   cycle detection, per-entity dedup/cooldown, budget guards (platform/01 §21).
2. **Consent / child-safety** (dominant). *Mitigation:* consent-gated every send, unsubscribe propagates
   across channels, **no child-data automations**, WhatsApp approved-templates-only (arch 08 §6, arch 14).
3. **Automations modifying source contexts.** *Mitigation:* orchestrate via public APIs/events only;
   permission ceiling — no workflow exceeds its author (platform/01 §3/§12).
4. **Destination/provider outage.** *Mitigation:* retry + DLQ + circuit breaker, durable Temporal state,
   no run loss (platform/01 §15).
5. **Read-model dependency (CDP/segments, G-8).** *Mitigation:* domain + engine + trigger/condition
   testable on fixtures; segment/timeline compute deferred — never faked.
6. **Provider integration** needs OAuth/HTTP/SDK. *Mitigation:* `MessageChannel`/Integration-Hub ports
   only; execution deferred.
7. **High-volume scale** (Egypt/GCC abandoned-cart recovery). *Mitigation:* triggers off the event
   stream (no hot-path coupling), stateless Temporal workers (KEDA), per-tenant concurrency caps
   (platform/01 §11/§14).
8. **Infra reality:** Temporal/ClickHouse/Postgres need the Docker host; milestones inherit that gate.

## 13. ADR impact

**None new.** Workflow/Automation (platform/01, extends arch 08) + Marketing (arch 08) + Notifications
+ Customer 360 (platform/03) + Identity consent + Experimentation (ADR-0014) + Attribution (arch 17) +
Integration Hub (growth/03) + Rule Engine (platform/02) are all contracted. The Workflow/Automation
context is a dedicated spec-contracted context (like the Feed engine / Customer 360) — **no new ADR**
(reuse per instruction). Feature-Flags API untouched (each trigger/action/journey flaggable via
Experimentation). If a formal ADR to pin the Workflow tactical model is wanted, it can be added — but
platform/01 already governs.

## 14. Decision-log updates

**New D-059** (recorded): the Customer Lifecycle & Marketing Automation Platform is realized by the
existing **Workflow/Automation** (platform/01) + **Marketing** (arch 08) contexts (+ Notifications,
Customer 360, Identity, Experimentation, Attribution, Analytics, Integration Hub, Promotions, Checkout
lead capture) — **no new context**; the journey engine is Temporal-backed versioned definitions;
**customer data only from the CDP**; **automations never modify source contexts** (orchestrate via
public APIs/events, permission-ceilinged); consent-gated + child-excluded; loop-prevention (cooldown/
cycle detection); engagement/behavioral stay in the tracking/`marketing.send.*` pipeline while journey/
campaign lifecycle are `workflow.*`/`marketing.*` domain events; providers + AI advisor + ClickHouse
read models are **ports/future**. **WhatsApp-first + COD confirmation + high-volume abandoned-cart
recovery + Arabic/RTL/multi-currency** are first-class for the Egypt/GCC market.

## 15. Sprint roadmap (milestones — later, approved build sprint)

M0 this design + D-059 (done). Then: **M1** Workflow domain (`WorkflowDefinition`/`WorkflowRun`/nodes,
`TriggerMatcher`/`ConditionEvaluator`/`ActionDispatcher`/`LoopGuard`, ports, events) + Marketing domain
(`Segment`/`Audience`/`Campaign`/`LifecycleStageDefinition` + segment DSL via Rule Engine) — pure/
offline-testable; **M2** Notifications `MessageChannel` ports + Workflow action adapters + **lead-recovery
+ abandoned-cart + COD-confirmation journeys** + consent gate; **M3** persistence (`workflow`/`marketing`
schemas + migration + repos; Temporal execution **deferred**); **M4** Customer 360 lifecycle/segment/
timeline read models (ClickHouse — **deferred**) + Attribution + Analytics; **M5** admin (node editor /
audience builder) + Experimentation binding; **deferred** — channel provider adapters (Integration Hub),
Temporal wiring, AI marketing advisor, predictive metrics.

## 16. Future extensions

AI marketing assistant (NL-to-workflow, proposes only — growth/10), marketplace workflow templates,
multi-armed-bandit journeys, cross-tenant template sharing (platform/01 §22), predictive metrics
(next-best-action, send-time optimization), real-time next-best-action via Customer 360 (platform/03 §22),
new channels/providers via `MessageChannel` + Integration-Hub adapters (no core change).

---

## Egypt / GCC optimization (Additional Requirements)

- **WhatsApp-first:** WhatsApp is a first-class `Channel` with Cloud API + regional providers
  (Infobip/MessageBird/Twilio) behind the `MessageChannel` port; COD-confirmation, order/shipping/
  delivery updates, and abandoned-cart recovery journeys are WhatsApp-primary.
- **Immediate lead capture:** the moment any identifying field is entered, Checkout autosaves +
  `identity.lead.captured` fires (Sprint 2.0/D-057) → a Workflow recovery journey starts even if
  checkout is abandoned (partial/complete lead + consent validation).
- **High-volume abandoned-cart recovery:** triggers off the event stream (no hot-path coupling),
  stateless Temporal workers with per-tenant concurrency — enterprise scale.
- **Multi-channel + localization:** Arabic/RTL content, per-country/currency/language variants (§22),
  consent per channel + jurisdiction.
- **Full compatibility:** consumes Tracking/CDP (2.1), Experimentation (ADR-0014), Recommendation
  (D-055), Promotions (D-056), Checkout (D-057), Catalog Intelligence (ADR-0016), Customer 360
  (platform/03) — no contradictions.

---

## STOP — awaiting approval

Design only. Deliverables: this **design doc** + **D-059** (ledger) + a doc-22 row for the
Workflow/Automation context. **No new ADR/context** (reuse per instruction). **No code, no migrations,
no infrastructure.** On approval I will start at **M1 (Workflow + Marketing domains)** — pure,
offline-testable, additive-only — reporting the Temporal, channel-provider (Integration Hub), and
ClickHouse read-model (G-8) dependencies honestly; consent/child-safety designed in from M1.
