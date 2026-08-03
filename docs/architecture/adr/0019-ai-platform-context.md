# ADR-0019: AI Platform — a centralized intelligence/copilot context that owns no business data

- **Status:** Proposed
- **Date:** 2026-07-10
- **Deciders:** Staff architecture (Sprint 2.5 — design only)
- **Affected documents:** 03 (bounded contexts), 22 (context map); growth/10 (AI CRO assistant),
  platform/05 (plugin SDK), arch 07/16, ADR-0014 (experimentation), ADR-0016 (catalog intelligence),
  ADR-0018 (licensing/AI credits), Sprint 2.1 (tracking), Sprint 2.3 (feature library), and the
  proposes-only AI ports defined per context in D-055/056/059/060/062. Design detail in
  `docs/implementation/SPRINT_2_5_AI_PLATFORM_COPILOT_DESIGN.md`.

## Context

Every prior sprint gave its context a **proposes-only AI port** (Recommendations D-055, Promotions
D-056, Marketing D-059, Migration D-060, Content/GEO D-062, Catalog Intelligence ADR-0016), and
growth/10 contracts an **AI CRO Assistant** (Claude-based, reads first-party data only, no child data,
no training, grounded/cited, read-only, proposes-only, human-in-the-loop, experiment-validated). Sprint
2.5 asks for a **centralized AI Platform**: a universal context-aware **Copilot**, cross-domain
**skills**, store-health synthesis, per-domain assistants, a **prompt library**, **AI memory**,
**provider abstraction**, **safety**, tracking, and experiments.

There is no single existing owner for this substrate (growth/10 is CRO-specific; the domain AI ports are
per-context). It is a distinct, cross-cutting capability with a hard, non-negotiable principle: **AI
owns no business data and never modifies business objects automatically — it analyzes/predicts/
recommends/generates/explains and automates only through approvals.**

## Decision

**We will add a new bounded context: `AI Platform`** (`@platform/ai`, schema `ai`) — a centralized
intelligence + orchestration substrate that **owns no business data**.

1. **Owns (AI substrate only):** `CopilotSession` (context-aware conversation), `AiSkill` (registered
   skill → delegates to a domain AI port), `AiSuggestion` (proposes-only lifecycle: generated → proposed
   → accepted/rejected/expired, with rationale/evidence/confidence/impact — growth/10), `PromptTemplate`
   (versioned library), `AiMemory` (long-term store context — PII-minimized), `AiProvider` (registry),
   `AiSafetyPolicy`.
2. **Orchestrates, never re-implements:** the per-context proposes-only AI ports (Content/Rec/Marketing/
   Catalog-Intelligence/Checkout, from prior sprints) remain the owners of domain-specific AI semantics;
   the AI Platform is the shared provider/prompt/safety/memory substrate + the copilot that surfaces
   them. It **reads** first-party read models (Customer 360, all health read models, CDP, analytics) —
   read-only.
3. **Owns no business data; approvals route through owning contexts.** An accepted `AiSuggestion` is
   applied **only via the owning context's public command** (never AI writing to any table); acting
   requires that capability's permission (growth/10 §7, ADR-0007). Human-in-the-loop is mandatory.
4. **Claude is the default model (growth/10), provider abstraction is additive.** `AiProvider` is a
   port allowing OpenAI/Anthropic/Google/Mistral/DeepSeek/Azure/Local/future; **Claude (Opus 4.8 /
   Sonnet / Haiku tiering) stays the platform default** per growth/10 §2. **Changing the default or the
   CRO-assistant's Claude tiering requires an ADR** (growth/10 "Requires ADR to change") — this ADR
   does **not** change it; it adds the extension seam.
5. **Safety is first-class (Part 14):** approval-required, confidence scores, source references
   (grounding), hallucination warnings, **PII protection (redact before send; no child data; no training
   on customer data** — growth/10 §2), prompt-injection protection, permission validation, rate limits,
   and WORM audit of every suggestion/acceptance/dismissal.
6. **Reuses, does not duplicate:** Experimentation (AI experiments + accepted-ideas→experiments, ADR-0014),
   Tracking (AI usage = canonical tracking events, Sprint 2.1), Feature Library (each skill/assistant
   registered + flaggable, Sprint 2.3), Licensing (AI-credit entitlement/metering, ADR-0018), AuditTrail
   (ADR-0009). Custom skills/providers extend via the Plugin SDK (platform/05).

## Consequences

- **Positive:** one owner for the AI substrate + copilot with the proposes-only/read-only/human-in-loop
  guardrails enforced in one place; domain contexts keep their AI semantics (no duplication); no business
  data moves into AI; provider choice becomes additive without weakening the Claude default; costs are
  entitlement-metered (AI credits) and tier-controlled.
- **Negative / trade-offs:** a new context is real surface — bounded by owning only AI artifacts (not
  business data). It depends on the domain AI ports + read models + an LLM provider (Claude), none fully
  built (named dependencies). Grounding/hallucination/PII controls are ongoing safety obligations, not
  one-time.
- **Follow-ups:** doc 22 gains an `AI Platform` row (this ADR is the gate); `ai.*` events land in doc 20
  with translators (not now); the provider adapters (Claude first) + prompt-injection/PII redaction
  services get their own build milestones; changing the model default/tiering away from Claude is a
  separate ADR (growth/10).

## Alternatives considered

- **A shared AI library only (like the Rule Engine), no context** — rejected: the copilot sessions,
  prompt library, AI memory, suggestion lifecycle, and provider/safety config are stateful and need an
  owner; a library alone can't hold them. (The provider/prompt/safety _substrate_ is library-like; the
  stateful artifacts make it a context.)
- **Put AI skills inside each domain context, no central platform** — rejected: the domain AI _ports_
  do stay per-context, but the copilot, cross-domain skills, store-health synthesis, prompt library,
  memory, provider abstraction, and safety need a central owner to avoid N re-implementations.
- **Provider-agnostic by default (drop Claude default)** — rejected: contradicts growth/10 (Claude
  standard + tiering requires ADR); the provider port is additive, the default stays Claude.
- **Let AI apply changes autonomously** — rejected hard: violates the core principle + growth/10 §7;
  everything is proposes-only, routed through owning contexts' commands with human approval + audit.

## Addendum — 2026-07-13 (Sprint 5.8 prep): prompt lifecycle, provider routing, dashboards

- **Status of addendum:** Accepted (additive; owns-no-business-data + proposes-only + Claude-default all unchanged).

Extends the AI substrate without changing its guardrails or its boundaries:

- **Prompt lifecycle:** `PromptTemplate` gains **versioning** + **testing** (evaluation runs against fixtures) and a
  **prompt library**; a **prompt marketplace** is a Marketplace listing type (ADR-0010), not a new owner.
- **Skills/agents/workflows:** `AiSkill` (existing) is joined by `AiTemplate`, `AiAgent`, and `AiWorkflow` — all
  **orchestration artifacts** that still delegate domain semantics to the per-context proposes-only ports and apply
  only via owning-context commands (human-in-the-loop).
- **Provider platform:** `AiProvider` (registry) gains **routing** (policy → provider), **benchmarking**, and
  **fallback chains**. Adapters target OpenAI / Claude / Gemini / Grok / OpenRouter (and future) — **Claude stays the
  platform default**; changing the default still requires its own ADR (growth/10).
- **Economics:** **cost** + **credit** + **usage** dashboards read from the generic `platform.usage.recorded.v1`
  contract (`@platform/usage`) and Licensing AI-credit entitlement (ADR-0018). AI still owns no business data.

Business contexts continue consuming AI **only through ports**.
