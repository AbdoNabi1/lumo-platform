# Engineering Manifest

> The **why** behind Lumo. Principles, not procedures — the reasoning the [Constitution](01-engineering-constitution.md)
> encodes. When a rule feels inconvenient, this document explains the cost it is protecting against.

---

## Why the platform exists

To run many merchants' commerce on one multi‑tenant core that is **fast, safe, and correct by
construction** — where a number shown to a merchant is provably the same number everywhere, and where new
capability is added without destabilizing what already works.

## Why DDD

Commerce is a web of invariants (a journal must balance, inventory can't go negative, a period can't be
posted into once closed). DDD puts each invariant **inside the aggregate that owns it**, so correctness is
local and enforced at the write, not scattered across services. Ubiquitous language keeps the code and the
business speaking the same words.

## Why Clean / Hexagonal architecture

The domain must outlive frameworks, databases, and transports. By pointing dependencies inward
(`domain ← application ← infrastructure`) and hiding I/O behind **ports**, the business rules stay pure and
**offline‑testable** — which is why the entire Finance and Analytics core runs green with no database.
Adapters (Prisma, ClickHouse, HTTP) are swappable details.

## Why event‑driven + the transactional outbox

Contexts must stay decoupled but consistent. A state change and its integration event are written in **one
transaction** to an outbox (ADR‑0003/0004/0005), then relayed — so we get exactly‑once semantics between
the database and the broker without distributed transactions. Consumers own no source data; they react.

## Why read models (CQRS)

A context must never reach into another's tables. Instead each publishes **read models** that others
consume (referenced by bare id, ADR‑0001). Reads are shaped for the reader; writes are shaped for
invariants. This is what lets Analytics read Finance without Analytics ever importing Finance.

## Why AI is proposals‑only

Financial and operational data must be **deterministic and auditable**. AI is powerful but probabilistic,
so it may **propose** (a forecast, a categorization) but never **write** business data. Deterministic rules
enforce; a proposal always carries an explicit "not applied" marker (ADR‑0019). This keeps trust and audit
intact.

## Why an immutable ledger

Money demands reproducibility. The Finance ledger is **append‑only double‑entry**; corrections are
reversing entries, and historical COGS/FX never change (ADR‑0024). This means any past report is
reproducible forever — the strongest possible guarantee for financial correctness.

## Why a semantic layer

A KPI defined twice will eventually disagree. The Analytics **semantic layer** defines each metric and
ratio **exactly once** (D‑064): Finance computes base amounts; Analytics owns the ratios (margins, ROAS).
Every report resolves through it, so "gross margin" means one thing platform‑wide.

## Why Zero Trust security

Multi‑tenant commerce is a high‑value target. Every request authenticates, resolves a tenant **before** any
business code runs (ADR‑0008), authorizes through one policy engine (ADR‑0007), and records an **immutable
WORM audit** (ADR‑0009). Sensitive financial actions require step‑up. Security is a property of the path,
not an afterthought.

## Why feature flags

Change must be reversible and gradual. Flags decouple deploy from release, enabling safe rollout and instant
rollback (`docs/architecture/12`).

## Why architecture over speed, quality over quantity

The expensive failure mode isn't slow delivery — it's **architectural debt** that compounds until every
change is risky. We optimize for the slope of the curve, not the first point on it. The goal is the best
platform, not the most code.

## Why duplication is unacceptable

Every duplicated formula, validation, or repository is a future inconsistency and a doubled maintenance
cost. **One source of truth** is the single highest‑leverage rule: it prevents whole classes of bugs before
they exist.

## Why simplicity, explicitness, determinism, and maintainability win

- **Simplicity** — no plugin systems or generic abstractions without a current requirement; complexity is a
  liability priced in future debugging.
- **Explicitness** — bare‑id references, typed expressions over `eval`, Result types over thrown control
  flow: the reader should never have to guess.
- **Determinism** — integer minor‑unit money, supplied clocks/ids, round‑half‑up math: the same inputs
  always produce the same outputs, which is what makes tests and audits trustworthy.
- **Maintainability** — code is read far more than written; the additive, boundaried, one‑source‑of‑truth
  design keeps the cost of the next change low. That is the whole game.
