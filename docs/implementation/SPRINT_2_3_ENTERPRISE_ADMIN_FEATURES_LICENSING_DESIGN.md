# Sprint 2.3 — Enterprise Administration, Feature Library & Licensing — Design

> **Status: DESIGN (design only) — 2026-07-10. No code, no infrastructure.** Behind **D-061**; Part 3
> introduces **[ADR-0018](../architecture/adr/0018-licensing-and-plans-context.md)**.
>
> - **Part 1 — Enterprise Administration** = existing contexts, additive: **Identity** (staff/teams/
>   roles/permissions — arch 03), **Keto/AccessControl** (ADR-0007/D-048), **AuditTrail** (ADR-0009
>   WORM), **Workflow** (approvals — platform/01 human-task), **Notifications** (notification center).
>   **No new context.**
> - **Part 2 — Feature Library** = additive to the **Experimentation** context (arch 12 §1: the flag
>   store *is* the Experimentation source of truth; growth/06 feature management; ADR-0014). A
>   `FeatureDefinition` **registry** + a `FeatureAvailability` resolver. **`packages/feature-flags`
>   public API is untouched.** No new context.
> - **Part 3 — Subscription Plans & Licensing** = a **new `Licensing & Plans` context** (ADR-0018) —
>   plans, entitlements, event-sourced usage metering; enforced via an additive `EntitlementGuard`
>   pipeline seam (like the ADR-0007 permission guard).
>
> **Grounding:** arch 03/07/09/12, growth/06 (feature management), platform/01 (workflow), ADR-0007/
> 0008/0009/0014, D-047 (pipeline), Tracking (Sprint 2.1). Nothing contradicted.
>
> **Guardrails:** additive only; **Feature Flags public API untouched**; RBAC via Keto (ADR-0007),
> audit WORM (ADR-0009); tenant-aware (ADR-0008); Licensing **owns no source data** (meters from
> events); enforcement is a guard, not a context edit; tenant-aware + PII-free outbox events; no
> runtime/Docker/K8s/infra change.

---

## Part 1 — Enterprise Administration (existing contexts, additive)

### Placement

| Feature | Owner |
|---|---|
| Staff accounts (invite/suspend/disable/delete/reset/MFA/API) | **Identity** (arch 03) + Kratos (D-048) |
| Teams, Roles (built-in + custom), Permissions | **Identity** (definitions) + **Keto** (tuples, ADR-0007) |
| Approval workflows | **Workflow/Automation** (human-task node, platform/01) |
| Audit trail (who/when/what/old/new/IP/session/device) | **AuditTrail** (ADR-0009, WORM `audit.entry.recorded`) |
| Activity timeline | Audit/Analytics **read model** (store-scoped) |
| Notifications center | **Notifications** (internal system notifications) |

### Aggregates / entities / value objects (Identity additive)

- **StaffUser** (aggregate) — `status` (`StaffStatus`: invited/active/suspended/disabled), `teams[]`,
  `roles[]`, `mfaEnabled`, `apiAccess`. Auth/MFA/reset via Kratos (D-048) — Identity holds the profile.
- **Team** (aggregate) — `type` (marketing/sales/support/warehouse/finance/operations + **custom**),
  members.
- **Role** (aggregate) — built-in (owner/admin/manager/marketing/customer_support/warehouse/accountant/
  developer) + **custom**; `permissions[]`.
- **PermissionGrant** (entity) — role→`Permission` mapping; the **Keto tuple** is the runtime store
  (ADR-0007); Identity owns the definition.
- **VOs:** `Permission` (`resource` × `Action`), `Action` (read/write/delete/approve/publish/export/
  import/manage — **future scopes additive**), `Resource` (catalog/orders/customers/analytics/tracking/
  checkout/promotions/recommendations/integrations/migration/marketing/automation/ai/settings/…),
  `StaffStatus`, `TeamType`, `RoleType`, `ApprovalType` (publishing/discounts/campaigns/bulk_import/
  bulk_delete/theme_changes/checkout_changes/feature_activation).
- **AuditEntry** (AuditTrail, ADR-0009 — extend additively): `actor`, `occurredAt`, `action`,
  `resource`, `oldValue`, `newValue`, `ip`, `sessionId`, `device`. Append-only WORM — **never lose
  history**.
- **ActivityTimeline** (read model) — store-scoped chronological, assembled from audit + domain events
  (product published, order refunded, campaign started, feature enabled, integration connected,
  migration started, experiment published).
- **NotificationCenter** (Notifications) — internal system notifications (sync_failed, migration_finished,
  payment_failed, tracking_issue, catalog_error, approval_pending).

### Events (Part 1)
`identity.staff.invited` / `.suspended` / `.disabled` / `.deleted`, `identity.role.changed`,
`identity.permission.granted` / `.revoked`, `workflow.approval.requested` / `.completed`,
`audit.entry.recorded` (exists, WORM). Tenant-aware, PII-free.

---

## Part 2 — Feature Library (Experimentation, additive)

### Concept

The **single source of truth for every capability**. Every context registers its features as a
`FeatureDefinition`; the `FeatureAvailability` resolver is the **one place** that answers "is feature X
available for this tenant/store/user/environment," composing flag + plan + permission + dependency +
config + approval. This minimizes ad-hoc toggles (the long-term goal).

### 3–5. Aggregate / entities / value objects

- **FeatureDefinition** (aggregate, Experimentation `experiment` schema) — the registry entry:
  `name`, `description`, `category` (`FeatureCategory`), `status` (`FeatureStatus`: stable/beta/
  experimental), `version`, `dependencies` (prerequisites + conflicts, growth/06 §4 — **cycle-rejected**),
  `ownerContext`, `requiredPermissions[]`, `requiredPlan` (→ Licensing), `health` (`FeatureHealth`),
  `documentationRef`, `visibility` (`FeatureVisibility`), `flagRef` (existing `FeatureFlag`),
  `experimentHandle?`, `rolloutReadiness`.
- **FeatureFlag** (existing, ADR-0014) — runtime on/off + rollout; **public API unchanged**.
- **VOs:** `FeatureCategory` (commerce, marketing, ai, analytics, tracking, checkout, catalog, inventory,
  pricing, recommendations, promotions, integrations, migration, seo, geo, aeo, feed_engine, automation,
  customer_360, b2b, marketplace, pos, subscription, developer, future) · `FeatureStatus` · `FeatureHealth`
  (healthy, disabled, dependency_missing, config_missing, deprecated, error, beta, experimental) ·
  `FeatureVisibility` (scope ∈ {store, tenant, environment} + environment ∈ {development, staging,
  production}; future plan/user/country) · **`FeatureAvailability`** (enabled, disabled, hidden, locked,
  requires_upgrade, requires_dependency, requires_permission, requires_configuration, requires_approval) ·
  `FeatureDependency` (prerequisite | conflict).
- **Domain service: `FeatureAvailabilityResolver`** (pure) — composes: `FeatureFlag` state
  (Experimentation) + `Entitlement` (Licensing — `requires_upgrade`) + Keto permission
  (`requires_permission`) + dependency graph (`requires_dependency`) + config presence
  (`requires_configuration`) + approval status (`requires_approval`) → one `FeatureAvailability`.
  `DependencyValidator` rejects invalid enable combinations (growth/06 §4).

### 6–7. Repositories / services
`FeatureDefinitionRepository`. Commands: `RegisterFeature`, `Enable`/`Disable`, `Schedule`, `Archive`,
`DuplicateConfig`, `ExportConfig`/`ImportConfig`, `Deprecate`; queries: `ResolveAvailability`,
`ValidateDependencies`. Rollout (progressive/percentage/country) reuses the **Experimentation
assignment engine** (ADR-0014) — no new rollout logic.

### 8. Events (Part 2)
`feature.registered`, `feature.enabled`, `feature.disabled`, `feature.deprecated`, `feature.health_changed`
(Experimentation-owned). Config import/export + toggles also emit `audit.entry.recorded` (WORM) and a
tracking event (below).

---

## Part 3 — Subscription Plans & Licensing (new `Licensing` context, ADR-0018)

### 3–5. Aggregates / entities / value objects

- **Plan** (aggregate) — `tier` (`PlanTier`: free/starter/growth/professional/enterprise/custom),
  `limits` (`PlanLimits`), `featureEntitlements[]` (which `FeatureDefinition`s the plan unlocks).
- **Subscription** (aggregate) — a tenant's plan: `planRef`, `state` (`SubscriptionState`: trial/active/
  grace/expired/suspended/cancelled), `period`, `renewal`.
- **License** (aggregate) — `kind` (license_key / subscription / enterprise_contract; offline-future),
  `state` (`LicenseState`), `key?`.
- **UsageCounter** (aggregate, per tenant×limit) — `limitKey`, `current`, `limit`, `remaining`;
  incremented by **consuming domain events** (event-sourced metering).
- **VOs:** `PlanTier` · `PlanLimits` (map of `LimitKey` → number: max_products/orders/staff/warehouses/
  api_calls/ai_credits/integrations/automations/workflows/experiments/stores/domains/brands/languages/
  markets/storage/media/themes/checkout_variants/recommendation_sets/promotions — **extensible**) ·
  `SubscriptionState` · `LicenseState` (active/trial/grace/expired/suspended/cancelled) ·
  `Entitlement` (resolved allow/deny + remaining) · `UpgradeRecommendation`.
- **Domain services (pure):** `EntitlementResolver` (plan + usage → `Entitlement`), `UsageMeter`
  (event → counter increment), `UpgradeRecommender` (near-limit → suggestion).
- **`EntitlementPort` / `EntitlementGuard`** — consulted in the command pipeline **like the ADR-0007
  permission guard**: hard limits fail-closed (`requires_upgrade`), soft limits warn. **Existing context
  command logic is unchanged** — the guard is an additive D-047 pipeline seam.

### 6–7. Repositories / services
`PlanRepository`, `SubscriptionRepository`, `LicenseRepository`, `UsageCounterRepository`. Commands:
`CreatePlan`, `AssignPlan`, `Upgrade`/`Downgrade`/`Renew`/`Cancel`/`RequestEnterprise`, `ActivateLicense`,
`StartTrial`; consumers: `OnResourceCreated` (meter). Queries: `GetUsage` (current/limit/remaining +
`UpgradeRecommendation`), `CheckEntitlement`.

### 8. Events (Part 3)
`licensing.plan.changed`, `licensing.subscription.activated` / `.renewed` / `.cancelled` / `.suspended` /
`.expired`, `licensing.license.activated`, `licensing.trial.started` / `.ended`,
`licensing.usage.limit_reached`. Tenant-aware, PII-free.

---

## 9. Read / write boundaries (all parts)

- **Reads:** Identity/Keto (permissions), Experimentation (flags), Licensing (entitlements/usage),
  dependency graph, config presence, approval status — the availability resolver **composes** them
  read-only. Licensing **meters from domain events** (owns no source data).
- **Writes:** Identity (staff/teams/roles), Experimentation (`FeatureDefinition`), Licensing (plans/
  subscriptions/licenses/usage-counters), AuditTrail (append-only), Notifications — each its own
  aggregates + outbox. **No context writes another's tables**; permission tuples → Keto; enforcement →
  `EntitlementGuard`/`AdminGuard` seams (no context-logic change).

## 10. Database additions (additive)

- **`identity` (additive):** `staff_users`, `teams`, `roles`, `permission_grants` (Keto owns tuples).
- **`experiment` (additive):** `feature_definitions` (+`feature_dependencies`); reuse `feature_flags`.
- **`licensing` (new schema):** `plans`, `subscriptions`, `licenses`, `usage_counters`.
- **`platform.audit_events` (additive columns):** old/new value, ip, session, device.
- **Read models:** activity timeline + usage dashboard (Postgres/ClickHouse). All: `tenant_id` +
  tenant-led uniques + `version` + timestamps (ADR-0008); **no cross-context FKs** (D-002); audit +
  usage append-only; expand-only; DDL later, **not now**.

## 11. API surface (Admin — design only, no UI)

RouteDefinitions (`@platform/http`, D-047) behind `AdminGuard` (ADR-0007/0009); **+ `EntitlementGuard`**
seam. Permissions e.g. `admin:staff`, `admin:roles`, `features:manage`, `billing:manage`.

| Part | Capabilities | Permission |
|---|---|---|
| 1 | staff invite/suspend/disable/delete/reset; team/role/permission CRUD; approval config; activity timeline; notifications | `admin:staff` / `admin:roles` / `admin:read` |
| 2 | feature enable/disable/schedule/archive/duplicate/export/import; dependency view; availability/health | `features:manage` / `features:read` |
| 3 | plan upgrade/downgrade/renew/cancel/request-enterprise; usage dashboard; license activate | `billing:manage` / `billing:read` (step-up) |

Net-new surfaces → **UI approval**. **Experimentation** (A/B/rollout/50-50/holdout per feature) via
`experimentHandle` (ADR-0014) — design only. **Tracking** (feature enabled/disabled, plan changed,
license activated, permission granted/revoked, role changed, staff invited, approval completed, config
imported/exported) → the **tracking pipeline** (Sprint 2.1 / arch 16), reusing existing architecture —
plus `audit.entry.recorded` (WORM) for the governance record.

## 12. Risks

1. **Feature Library becoming a god-object / bottleneck.** *Mitigation:* the registry holds **metadata
   + a resolver**; actual gating stays distributed (flags in Experimentation, entitlements in Licensing,
   permissions in Keto) — the library **composes**, it doesn't own all logic.
2. **Feature Flags public API change.** *Mitigation:* `FeatureDefinition` is additive; `packages/feature-
   flags` port untouched (constraint honored).
3. **Entitlement enforcement over-blocking / hot-path cost.** *Mitigation:* `EntitlementGuard` seam
   (cached, ADR-0007 pattern); hard limits fail-closed, soft limits warn; opt-in per command.
4. **Usage-metering accuracy** (eventual consistency). *Mitigation:* counters from events + periodic
   reconciliation; real-time hard limits via the synchronous guard.
5. **Audit completeness ("never lose history").** *Mitigation:* WORM append-only (ADR-0009); no UPDATE
   path.
6. **RBAC complexity.** *Mitigation:* reuse Keto (ADR-0007) — don't reinvent authorization.
7. **Approval workflows blocking ops.** *Mitigation:* Workflow human-tasks with timeout/escalation
   (platform/01).
8. **Plan/license state edge cases** (grace/trial/suspension). *Mitigation:* explicit state machine +
   events; fail-safe to last-known entitlement on Licensing outage.

## 13. ADR impact

**Part 1: none new** (Identity + Keto/ADR-0007 + AuditTrail/ADR-0009 + Workflow/platform/01 +
Notifications). **Part 2: none new** (additive to Experimentation; arch 12 + growth/06 + ADR-0014;
Feature-Flags API untouched). **Part 3: new [ADR-0018](../architecture/adr/0018-licensing-and-plans-
context.md)** — the `Licensing & Plans` context + the `EntitlementGuard` pipeline seam. Frozen ADRs
respected; no context scope reduced.

## 14. Decision-log updates

**New D-061** (paired with ADR-0018): Part 1 Enterprise Admin = Identity (staff/roles/permissions) +
Keto + AuditTrail + Workflow (approvals) + Notifications; Part 2 Feature Library = additive
`FeatureDefinition` registry + `FeatureAvailabilityResolver` in Experimentation (Feature-Flags API
untouched, rollout via the existing assignment engine, dependency-cycle-rejected); Part 3 Licensing =
new context (Plan/Subscription/License/UsageCounter), **event-sourced metering (owns no source data)**,
enforcement via an additive `EntitlementGuard` seam; availability composes flag+plan+permission+
dependency+config+approval; important actions → tracking pipeline + WORM audit.

## 15. Sprint roadmap (milestones — later, approved build sprint)

M0 this design + ADR-0018 + D-061 (done). Then: **M1** domains (Identity staff/team/role/permission;
Experimentation `FeatureDefinition` + `FeatureAvailabilityResolver` + `DependencyValidator`; Licensing
`Plan`/`Subscription`/`License`/`UsageCounter` + `EntitlementResolver`/`UsageMeter`; AuditEntry
extension) — pure/offline-testable; **M2** application services + `EntitlementGuard`/approval seams +
usage-metering event consumers + translators; **M3** persistence (`identity`/`experiment`/`licensing`
schema additions + migrations + repos; Keto tuple wiring); **M4** admin surfaces (staff/roles, Feature
Library, Licensing/usage dashboard, notifications center) + Experimentation binding + Tracking events;
**deferred** — Keto/Kratos live wiring, ClickHouse usage/activity read models, billing/PSP collection,
offline license, AI plan/feature advisors.

## 16. Future extensions

Plan-based / user-based / country-based feature visibility (the `FeatureVisibility` VO already models
scope); progressive/percentage/country rollout via the Experimentation engine; offline licenses;
billing/PSP collection (Payments/ADR-0012); usage-based pricing; the **Tenancy** context (doc 22) owning
the tenant identity Licensing references; AI advisors (plan-fit, feature-adoption, right-sizing —
proposes only); a public feature-catalog API so every future capability self-registers (the long-term
single-source-of-truth goal).

---

## Requirements → design index

| Requirement | Where | Requirement | Where |
|---|---|---|---|
| P1 Staff/Teams/Roles/Perms | Part 1 (Identity + Keto) | P2 Health | FeatureHealth |
| P1 Approvals | Workflow human-task | P2 Availability | FeatureAvailabilityResolver |
| P1 Audit trail | AuditTrail (ADR-0009) | P3 Plans/limits | Plan + PlanLimits |
| P1 Activity timeline | read model | P3 Licensing states | License/Subscription state |
| P1 Notifications center | Notifications | P3 Usage dashboard | UsageCounter + GetUsage |
| P2 Categories/registry | FeatureDefinition | P3 Upgrade path | Upgrade/Downgrade/... |
| P2 Controls | §6-7 commands | Experimentation | experimentHandle (ADR-0014) |
| P2 Dependencies | DependencyValidator | Tracking | §11 tracking pipeline |

---

## STOP — awaiting approval

Design only. Deliverables: this **design doc** + **ADR-0018** (Licensing context) + **D-061** + doc-22
row (`Licensing`). **No code, no migrations, no infrastructure.** On approval I will start at **M1
(Identity admin + Feature Library + Licensing domains)** — pure, offline-testable, additive-only — with
the Feature-Flags API untouched, RBAC on Keto, audit WORM, and the `EntitlementGuard` as a pipeline seam
(never a context edit); Keto/Kratos/ClickHouse/billing dependencies reported honestly.
