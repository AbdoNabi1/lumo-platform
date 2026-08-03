# Sprint 2.5 — AI Platform, AI Copilot & Intelligent Agents — Design

> **Status: DESIGN (design only) — 2026-07-10. No code, no infrastructure.** Behind
> **[ADR-0019](../architecture/adr/0019-ai-platform-context.md)** / **D-063**.
>
> **New `AI Platform` bounded context** (`@platform/ai`, schema `ai`) — a centralized intelligence +
> copilot substrate that **owns no business data** and **never modifies business objects automatically**.
> It orchestrates the per-context proposes-only AI ports (Recommendations D-055, Promotions D-056,
> Marketing D-059, Migration D-060, Content/GEO D-062, Catalog Intelligence ADR-0016) and generalizes
> the AI CRO Assistant (growth/10) into a platform.
>
> **Grounding:** growth/10 (AI CRO assistant — Claude, read-only, proposes-only, grounded, no-child-data,
> human-in-loop, experiment-validated), platform/05 (plugin SDK), arch 07/16, ADR-0009/0014/0016/0018,
> Sprint 2.1 (tracking), Sprint 2.3 (feature library + AI-credit licensing), Customer 360 (platform/03),
> all prior AI ports. **Nothing contradicted** — growth/10's Claude default + tiering + guardrails are
> reused, not changed.
>
> **Core principle (enforced everywhere):** AI **analyzes / predicts / recommends / generates /
> explains / automates-through-approvals** — it **owns no business data, never auto-applies**, and every
> accepted suggestion routes through the **owning context's public command** with the acting user's
> permission + WORM audit. **Merchant approval is required for any proposed change.**
>
> **Guardrails:** additive only; **existing public APIs untouched**; **Claude default** (growth/10 —
> changing it needs an ADR); PII redacted / no child data / no training on customer data (growth/10);
> tenant-aware (ADR-0008); AI usage = canonical tracking (Sprint 2.1) + AI-credit entitlement (ADR-0018);
> Feature-Flags API untouched; no runtime/Docker/K8s/infra change.

---

## 1. Architecture

The Copilot understands the current context, routes to a skill, the skill reasons over first-party read
models via a provider (Claude default), and returns a **grounded, proposes-only suggestion**; on
approval it routes through the owning context's public command.

```mermaid
flowchart LR
  UI[Copilot - context-aware, everywhere] --> CTX[AiContext: screen/store/product/customer/...]
  CTX --> ORCH[CopilotOrchestrator -> SkillDispatcher]
  ORCH --> SKILL[AiSkill -> domain AI port]
  RM[(First-party read models: Customer360 / health / CDP / analytics)] -->|read-only| SKILL
  MEM[(AiMemory: brand voice/style/rules)] --> SKILL
  PROMPT[(PromptTemplate library)] --> SKILL
  SKILL --> PROV[[AiProvider port - Claude default; OpenAI/Google/... additive]]
  PROV --> SAFE[SafetyGuard: PII redact, prompt-injection, permission, confidence, rate-limit]
  SAFE --> SUG[(AiSuggestion - grounded, proposes-only)]
  SUG --> H{Human approval}
  H -- approve --> CMD[Owning context public command]
  H -- reject --> DROP[dismissed]
  SUG -. prompt/suggestion/accept/reject .-> TRK[(Tracking pipeline - Sprint 2.1)]
  SUG --> AUDIT[(audit.entry.recorded WORM)]
  ACCEPT[Accepted CRO idea] --> EXP[Experimentation - validates impact]
```

## 2. Bounded-context placement (16 parts → owner)

| Part | Owner |
|---|---|
| 1 Copilot (everywhere) / 2 Context awareness | **AI Platform** (`CopilotSession` + `AiContext`) |
| 3 Skills / 5–10 domain assistants | **AI Platform** skills → delegate to each context's **AI port** (Content/Rec/Marketing/Catalog-Intel/Checkout) |
| 4 AI Store Health | **AI Platform** synthesizes existing health read models (Catalog Intelligence, Feed, Event Health Center, checkout/SEO/GEO/rec/promotion/campaign/automation/customer/revenue/conversion/inventory) |
| 11 Prompt library | **AI Platform** (`PromptTemplate`) |
| 12 AI memory | **AI Platform** (`AiMemory`, PII-minimized) |
| 13 Providers | **AI Platform** (`AiProvider` port; Claude default per growth/10) |
| 14 Safety | **AI Platform** (`AiSafetyPolicy` + `SafetyGuard`) |
| 15 AI tracking | **Tracking/CDP** (Sprint 2.1 canonical model) |
| 16 AI experiments | **Experimentation** (ADR-0014) |
| — Feature Library / Licensing | Sprint 2.3 (each skill flaggable + AI-credit metered) |

**Why a new context:** the copilot/prompt-library/memory/suggestion-lifecycle/provider/safety substrate
has no existing owner and needs one to enforce the proposes-only/read-only/human-in-loop guardrails in
one place; domain AI *semantics* stay per-context (ADR-0019).

## 3. Aggregates (`ai` schema)

Roots carry `tenantId` + `version` (ADR-0008); refs bare ids (ADR-0001).

| Aggregate | Purpose |
|---|---|
| **CopilotSession** | context-aware conversation: `context` (`AiContext`), `messages[]`, `skillInvocations[]` |
| **AiSkill** _(registry)_ | a skill: `type` (`AiSkillType`), `category`, `promptTemplateRef`, `ownerContext` (domain AI port it delegates to), `requiredPermission`, `requiredPlan`, `flagRef`, `experimentHandle?` |
| **AiSuggestion** _(proposes-only lifecycle)_ | `type`, `status` (generated→proposed→accepted/rejected/expired), `rationale`, `evidence` (`SourceReference[]`), `confidence`, `impact` (`ImpactEstimate`), `implementationPath`, `targetContext` + `targetCommand` |
| **PromptTemplate** _(versioned)_ | Part 11: `category`, `variables`, versions, approval, import/export |
| **AiMemory** _(PII-minimized)_ | Part 12: brand voice/style/audience/business-rules/tone/strategy |
| **AiProvider** _(registry)_ | Part 13: provider config; **Claude default** (growth/10); model tiers |

## 4. Entities

`CopilotMessage`, `SkillInvocation` (input/output/provider/model/tokens/cost), `PromptVersion`,
`MemoryEntry` (scoped), `EvidenceItem` (cited metric/segment — grounding), `SafetyViolation`. Children
of the aggregates.

## 5. Value objects

`AiContext` (screen, store, product, customer, campaign, funnel, checkout, experiment, recommendation,
promotion, integration, workflow — refs by id; Part 2) · `AiSkillType` (answer, generate_report,
explain_metric, find_problems, suggest_improvements, generate_product/category/description/seo/geo/aeo/
blog/landing/email/whatsapp/ad/headline/faq/structured_data/schema_org/knowledge_graph/image_prompt/
video_prompt; Part 3) · `SuggestionStatus` · `ConfidenceScore` (0–1) · `SourceReference` (grounding
citation — growth/10) · `ImpactEstimate` (range + confidence) · `ProviderType` (anthropic **[default]**,
openai, google, mistral, deepseek, azure_openai, local, future) · `ModelTier` (deep=Opus 4.8, routine=
Sonnet, triage=Haiku — growth/10 §2) · `SafetyFlag` (hallucination, pii, prompt_injection) ·
`MemoryScope` (brand_voice, store_style, target_audience, business_rules, tone, strategy) ·
`PromptVariable` · `HealthDomain` (store/tracking/catalog/checkout/seo/geo/recommendation/promotion/feed/
campaign/automation/customer/revenue/conversion/inventory — Part 4).

## 6. Repositories (ports)

`CopilotSessionRepository`, `AiSkillRepository`, `AiSuggestionRepository`, `PromptTemplateRepository`,
`AiMemoryRepository`, `AiProviderRepository`. Store-health + AI-usage = read models. Platform contract:
optional `tx` (ADR-0003), same-tx outbox, version-checked.

## 7. Application services & ports

- **Domain services (pure):** `CopilotOrchestrator` (context → skill routing), `SkillDispatcher`
  (invoke skill → owning context's AI port via the provider), `SafetyGuard` (Part 14 — PII redact,
  prompt-injection detect, permission validate, confidence gate, rate limit), `GroundingService`
  (attach `SourceReference`s + confidence — growth/10), `StoreHealthSynthesizer` (compose health read
  models → report), `SuggestionRouter` (on accept → owning context's **public command**; never AI
  writes directly).
- **Ports (interfaces only — deferred):** `AiProviderPort` (`complete(prompt, model, params)` — **Claude
  default**; others additive; no SDK/HTTP now); **the existing per-context AI ports** (Content/Rec/
  Marketing/Catalog-Intel/Checkout — reused, not re-implemented); read-model ports (Customer 360, health,
  CDP, analytics — read-only).
- **Commands:** `RunCopilot`, `InvokeSkill`, `GenerateSuggestion`, `AcceptSuggestion` (→ owning command,
  permission-checked), `RejectSuggestion`, `ManagePromptTemplate` (+version/approve/import/export),
  `UpdateAiMemory`, `ConfigureProvider`, `GetStoreHealth`.

## 8. Domain events + tracking split

**Domain events (outbox, `ai.*`; tenant-aware, PII-free — ids/status/scores only):**
`ai.suggestion.generated` / `.accepted` / `.rejected`, `ai.copilot.session_started`,
`ai.prompt_template.published`, `ai.memory.updated`, `ai.provider.changed`. Every suggestion/accept/
dismiss also → **`audit.entry.recorded` (WORM)** (growth/10 §1).

**AI usage is TRACKING (Part 15 — reuse the canonical model, Sprint 2.1, do NOT invent):**
`prompt_executed`, `suggestion_generated`, `suggestion_accepted`, `suggestion_rejected`,
`workflow_generated`, `content_generated`, `report_generated`, `prediction_generated` — the requested
names are these tracking events (with model/provider/tokens/cost), not domain outbox.

## 9. Read / write boundaries

- **Reads (read-only):** first-party read models only (Customer 360, all health read models, CDP,
  analytics, catalog/checkout/etc). **No child data; no training on customer data; PII redacted before
  any provider call** (growth/10 §2).
- **Writes:** only AI-Platform aggregates (sessions/skills/suggestions/prompts/memory/providers) + outbox.
  **AI owns no business data and never mutates another context** — accepted suggestions execute via the
  **owning context's public command** with the user's permission (human-in-the-loop). AI memory is
  PII-minimized ("never store sensitive data unnecessarily").

## 10. Database additions (additive `ai` schema)

`copilot_sessions`, `ai_skills`, `ai_suggestions`, `prompt_templates` (+versions), `ai_memory`,
`ai_providers`. Store-health + AI-usage analytics = read models (ClickHouse/Postgres). All: `tenant_id`
+ tenant-led uniques + `version` + timestamps (ADR-0008); **no cross-context FKs** (D-002); JSON for
`context`/`evidence`/`variables`/`memory`; PII-minimized; expand-only; DDL later, **not now**.

## 11. API surface

- **Admin/Copilot (RouteDefinitions + AdminGuard; `ai:use` / `ai:manage`; acting on a suggestion needs
  the target capability's permission — growth/10 §7):** run copilot, invoke skill, list/accept/reject
  suggestions, manage prompt templates, edit AI memory, configure provider, store-health dashboard.
  Net-new surfaces → **UI approval** (growth/10). **+ `EntitlementGuard`** meters **AI credits**
  (ADR-0018).
- **Reuse:** Experimentation (prompt/model/temperature/provider A/B via `experimentHandle`; accepted CRO
  ideas → experiments — ADR-0014, growth/10 §6); Feature Library (each skill/assistant registered,
  Sprint 2.3); Tracking (canonical AI events, Sprint 2.1). **No existing public API is modified.**

## 12. Risks

1. **AI mutating/owning business data** (the cardinal risk). *Mitigation:* read-only + proposes-only +
   accept-routes-through-owning-command + human-in-the-loop + permission-checked + WORM audit
   (growth/10 §7). Enforced structurally.
2. **Hallucination.** *Mitigation:* grounded outputs with `SourceReference`s + confidence scores +
   hallucination warnings + mandatory human approval (growth/10 §2/§7); impact validated only by the
   experiment that follows.
3. **PII / child data / training leakage.** *Mitigation:* PII redaction before send, **no child data**,
   **no training on customer data**, consent-respecting (growth/10 §2, arch 14, ADR-0006).
4. **Prompt injection.** *Mitigation:* `SafetyGuard` (input sanitization, permission validation,
   sandboxed skills, egress control).
5. **Provider default drift.** *Mitigation:* **Claude stays default** (growth/10); multi-provider is
   additive; changing default/CRO-tiering requires an ADR.
6. **Cost / rate limits.** *Mitigation:* AI-credit entitlement (ADR-0018) + rate limits (safety) + model
   tiering (Opus/Sonnet/Haiku by task — growth/10 §2).
7. **AI memory storing sensitive data.** *Mitigation:* PII-minimized scopes; never store sensitive data
   unnecessarily (Part 12).
8. **Copilot god-object.** *Mitigation:* orchestrates + delegates to domain AI ports; owns no domain
   logic or data.
9. **Provider / read-model / ML dependencies (G-8).** *Mitigation:* orchestration + safety + suggestion
   lifecycle testable on fixtures; provider adapters (Claude first) + read models deferred — never faked.

## 13. ADR impact

**New [ADR-0019](../architecture/adr/0019-ai-platform-context.md)** — the AI Platform context. It
**reuses growth/10's guardrails** (Claude default + tiering, read-only, proposes-only, no-child-data,
no-training, grounded, human-in-loop, experiment-validated) — **not** changed; the provider abstraction
is additive (changing the Claude default/tiering is a separate ADR per growth/10). Reuses Experimentation
(ADR-0014), Tracking (Sprint 2.1), Feature Library + AI-credit Licensing (Sprint 2.3, ADR-0018),
AuditTrail (ADR-0009), Plugin SDK (platform/05). **No existing public API modified.**

## 14. Decision-log updates

**New D-063** (paired with ADR-0019): the AI Platform is a **new context that owns no business data** —
copilot + skills + suggestion lifecycle + prompt library + memory + provider + safety substrate;
orchestrates per-context proposes-only AI ports and synthesizes health read models; **Claude default**
(growth/10, changing needs an ADR) with additive provider abstraction; **AI never auto-applies** —
accepted suggestions route through owning contexts' public commands, permission-checked + WORM-audited;
grounded/cited outputs, PII-redacted, no child data, no training; AI usage = canonical tracking (Sprint
2.1); AI credits metered (ADR-0018); every skill flaggable (Feature Library) + A/B-able (Experimentation).

## 15. Sprint roadmap (milestones — later, approved build sprint)

M0 this design + ADR-0019 + D-063 (done). Then: **M1** AI-Platform domain (`CopilotSession`/`AiSkill`/
`AiSuggestion`/`PromptTemplate`/`AiMemory`/`AiProvider`, `CopilotOrchestrator`/`SkillDispatcher`/
`SafetyGuard`/`GroundingService`/`SuggestionRouter`/`StoreHealthSynthesizer`, ports, `ai.*` events) —
pure/offline-testable; **M2** application services + `SafetyGuard`/permission/AI-credit seams + accept→
owning-command routing + tracking/translator; **M3** persistence (`ai` schema + migration + repos);
**M4** admin/copilot surfaces + Experimentation binding + Feature-Library registration + health
synthesis; **deferred** — `AiProviderPort` adapters (**Claude first**), PII-redaction/prompt-injection
services, ClickHouse AI-usage/health read models, per-domain AI-port implementations, local models.

## 16. Future extensions

Autonomous-with-approval agents (multi-step, still human-gated), custom skills/providers via the Plugin
SDK (platform/05), on-device/local models, retrieval over the store's own content/knowledge base,
voice/agent commerce copilots, cross-tenant benchmark insights (privacy-safe), and NL-to-workflow /
NL-to-rule authoring (platform/01/02) — all proposes-only, merchant-approved, no business-data ownership.

---

## Requirements → design index

| Part | Where | Part | Where |
|---|---|---|---|
| 1 Copilot | §3 CopilotSession | 9 Rec assistant | §7 delegate to Rec AI port (D-055) |
| 2 Context awareness | §5 AiContext | 10 Checkout assistant | §7 delegate to Checkout AI port |
| 3 Skills | §3 AiSkill + §5 AiSkillType | 11 Prompt library | §3 PromptTemplate |
| 4 Store health | §7 StoreHealthSynthesizer | 12 AI memory | §3 AiMemory (PII-min) |
| 5 Marketing assistant | §7 delegate to Marketing AI (D-059) | 13 Providers | §5 ProviderType (Claude default) |
| 6 Analytics assistant | §7 read-model NLQ/forecast | 14 Safety | §7 SafetyGuard |
| 7 Automation assistant | §7 delegate to Workflow (D-059) | 15 AI tracking | §8 canonical events |
| 8 Content assistant | §7 delegate to Content AI (D-062) | 16 AI experiments | §11 Experimentation |

---

## STOP — awaiting approval

Design only. Deliverables: this **design doc** + **ADR-0019** (AI Platform context) + **D-063** + doc-22
row (`AI Platform`). **No code, no migrations, no infrastructure.** On approval I will start at **M1
(AI-Platform domain)** — pure, offline-testable, additive-only — with the proposes-only / read-only /
owns-no-business-data / human-in-the-loop / Claude-default / no-child-data guardrails enforced from the
first batch; provider/read-model/ML dependencies reported honestly.
