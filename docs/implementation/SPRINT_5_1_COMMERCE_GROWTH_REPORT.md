# Sprint 5.1 — Commerce Growth Platform (Implementation Report)

**Date:** 2026-07-13 · **Contexts:** `services/{promotions,coupons,loyalty,wishlist}` · **Status:** Delivered, gates green

## 1. Rule 1 findings — what already existed

Recon (glob + grep across `services`, `packages/db`, ADRs, events catalog) confirmed **none** of the four
contexts existed:

- No `services/promotions|coupons|loyalty|wishlist`; no `Promotion`/`Coupon`/`LoyaltyAccount`/`Wishlist`
  aggregate; no `promotions|coupons|loyalty|wishlist` Prisma schema; no producer events for any of them.
- **Pricing** already owns `PricingRule` (price-list adjustments) — a _different_ aggregate/concern from
  `Promotion.PromotionRule` (campaign-level promotion logic). No duplication: promotion rules determine a
  discount; pricing rules adjust base prices.
- **ADR-0014 (Status: Proposed)** tentatively assigns wishlist/reviews to a future `social` context
  ("contract only; deferred"); the events catalog lists a planned 2-segment `wishlist.item_added.v1`.

### Architecture-conflict evaluation (Stop Condition)

The only ownership tension is **Wishlist vs. the Proposed ADR-0014 `social` context**. It is **not a blocking
conflict**: ADR-0014 is _Proposed_ (not Accepted), the `social` context does not exist, and nothing is built
against that assignment — so a dedicated `wishlist` context does not collide with any _implemented_ ownership.
This sprint's explicit instruction supersedes the deferred placeholder. Canonical 3-segment names
(`wishlist.wishlist.*` / `wishlist.item.*`) are used (the planned `wishlist.item_added` was 2-segment and would
fail FF-ARCH-07). **Flagged, not worked around.** All non-conflicting parts implemented in full.

## 2. What was added (all four, full stack — domain/VOs/events/app/ports/repos/prisma/mappers/translation/HTTP/runtime/tests)

| Context                                 | Aggregate + highlights                                                                                                                                                                                                                                                                                                                                                                                     | Events                                              | Ownership honored                                                                            |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| **Promotions** (`@platform/promotions`) | `Promotion` (draft→scheduled→active→paused→expired→archived) + `PromotionRule`/`PromotionCondition`/`PromotionReward`/`PromotionSchedule`/`PromotionCampaign`/`CustomerEligibility` VOs. Automatic + Buy-X-Get-Y + %/fixed/free-shipping rewards; cart/product/category scopes; eligibility; usage limits; stackable; priority; effective dates. Pure `evaluate()` → **determination only** (no price set) | 8 (`promotions.promotion.*`)                        | Only DETERMINES a discount; Pricing owns prices, Checkout applies, Orders snapshot           |
| **Coupons** (`@platform/coupons`)       | `Coupon` (active→disabled→expired→depleted) + `CouponCode` VO + append-only `CouponRedemption`. Single/multi-use, public/customer-specific, expiry, usage limits, campaign assoc. Redemption idempotent (keyed); verifies the promotion is active via `PromotionsPort`                                                                                                                                     | 5 (`coupons.coupon.*`)                              | Only AUTHORIZES a promotion (no discount computed)                                           |
| **Loyalty** (`@platform/loyalty`)       | `LoyaltyAccount` (active/suspended/closed) + `LoyaltyPoint` wallet + append-only `LoyaltyTransaction` + `RewardTier` ladder + `Reward`. Earn/spend/cashback/referral (idempotent by key), tier upgrades, wallet balance, reward redemption                                                                                                                                                                 | 8 (`loyalty.account/points/tier/reward/referral.*`) | Points are not money — captures **no payment**; rewards emit events, **never modify orders** |
| **Wishlist** (`@platform/wishlist`)     | `Wishlist` (active/archived) + `WishlistItem` VO (product refs only). Favorite/save-for-later, idempotent add, remove, share (token), move-to-cart via `CartPort` + event                                                                                                                                                                                                                                  | 7 (`wishlist.wishlist/item.*`)                      | Owns **no product data**; **never modifies the cart** (port call + event)                    |

Shared plumbing reused verbatim (no duplication): `@platform/domain` kernel, `@platform/messaging`
outbox/translator/event-bus, `@platform/repository` UoW seam, `@platform/db` Prisma outbox + `PrismaUnitOfWork`,
the per-context in-memory/Prisma composition-root pattern, the `present()` presenter, the admin `guarded()`
facade + `AdminGuard`, the runtime `RuntimeModule` boot-verification pattern. Every requirement met:
multi-tenant, optimistic locking, versioned aggregates, JSONB read-model-friendly rows, outbox-ready,
analytics-compatible (canonical events), replay-safe (coupon/loyalty idempotency keys), idempotent where required.

## 3. Ownership verification (mission rules) — enforced by `pnpm arch` (0 violations)

- Pricing owns prices ✔ (Promotions returns a determination, never a price). Promotions only modify price
  _determination_ ✔. Coupons only authorize promotions ✔ (`PromotionsPort.isActive`). Checkout applies
  promotions ✔ (evaluate is exposed; Checkout is the applier). Orders only snapshot ✔ (not touched).
- Payments never calculate promotions ✔. Catalog never owns discounts ✔. Wishlist never owns products ✔
  (refs only). Loyalty never captures payments ✔. Rewards never modify orders directly ✔ (event only).
- Every context communicates only through ports (`PromotionsPort`, `CartPort`) and canonical events ✔.

## 4. Verification (all green)

- **Typecheck:** promotions, coupons, loyalty, wishlist, `apps/admin`, `apps/runtime` — **0 errors**.
- **Tests:** promotions **8**, coupons **7**, loyalty **9**, wishlist **7**; admin **19**, runtime **20** (18 modules; sorted-name + length assertions updated).
- **Architecture (`pnpm arch`):** **0 violations** (995 modules).
- **Governance (`pnpm governance`):** **0 blocking, 0 warnings** (FF-ARCH-07 event naming + FF-SEC-05 tenant scoping pass for all four); knowledge index regenerated.
- **Duplication (`jscpd`):** **2.82% tokens** (< 3.2% threshold).

## 5. Deferred work

- **`social` context / ADR-0014 reconciliation.** ADR-0014 (Proposed) tentatively placed wishlist under a
  future `social` context. Delivered Wishlist as its own context per this sprint; an ADR update to record the
  ownership decision (dedicated `wishlist` context vs. `social`) is deferred to the architecture track.
- **Checkout wiring of Promotions/Coupons.** Promotions `evaluate` and Coupons `redeem` are built and exposed;
  the Checkout-side application of determinations (combining stackable rewards into totals) belongs to Checkout
  and is out of this sprint's scope.
- **Production port adapters.** `PromotionsPort` (Coupons→Promotions) and `CartPort` (Wishlist→Cart) ship with
  in-memory adapters; real cross-context adapters are wired at the composition root in a later phase (G-39).
- **Shared testing-adapters kit.** The per-context in-memory UoW/presenter/repository boilerplate now repeats
  across 18 contexts; extracting a `@platform/testing-adapters` package would retire the recurring (still
  sub-threshold) jscpd pressure. Non-blocking.
