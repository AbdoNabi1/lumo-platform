import { UniqueEntityId } from "@platform/domain";
import type { Result } from "@platform/types";
import { UnexpectedError } from "@platform/utils";
import { WishlistItem } from "../domain/value-objects/wishlist-item";
import { WishlistStatus, type WishlistStatusValue } from "../domain/value-objects/wishlist-status";
import { Wishlist } from "../domain/wishlist";

export interface WishlistRow {
  readonly id: string;
  readonly customerRef: string;
  readonly name: string;
  readonly shared: boolean;
  readonly shareToken: string | null;
  readonly status: string;
  readonly items: unknown;
  readonly version: number;
}

interface StoredItem { readonly productRef: string; readonly variantRef?: string; readonly note?: string; readonly addedAt: string }

function must<T>(result: Result<T, { message: string }>, what: string): T {
  if (!result.ok) throw new UnexpectedError(`Corrupt wishlist row: invalid ${what} (${result.error.message})`);
  return result.value;
}

function toArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Persistence ↔ aggregate mapping for {@link Wishlist}. Mapping only — no I/O. */
export class WishlistMapper {
  static toDomain(row: WishlistRow): Wishlist {
    const items = toArray(row.items).map((raw) => {
      const i = raw as StoredItem;
      return must(WishlistItem.create(i.productRef, new Date(i.addedAt), { ...(i.variantRef !== undefined ? { variantRef: i.variantRef } : {}), ...(i.note !== undefined ? { note: i.note } : {}) }), "item");
    });
    return Wishlist.reconstitute(
      UniqueEntityId.from(row.id),
      { customerRef: row.customerRef, name: row.name, shared: row.shared, shareToken: row.shareToken, status: WishlistStatus.from(row.status as WishlistStatusValue), version: row.version },
      { items },
    );
  }

  static toRow(wishlist: Wishlist, tenantId: string) {
    return { id: wishlist.id.toString(), tenantId, version: 1, customerRef: wishlist.customerRef, ...WishlistMapper.fields(wishlist) };
  }

  static toUpdate(wishlist: Wishlist) {
    return WishlistMapper.fields(wishlist);
  }

  private static fields(wishlist: Wishlist) {
    return {
      name: wishlist.name,
      shared: wishlist.shared,
      shareToken: wishlist.shareToken,
      status: wishlist.status.value,
      items: wishlist.items.map((i) => ({ productRef: i.productRef, ...(i.variantRef !== undefined ? { variantRef: i.variantRef } : {}), ...(i.note !== undefined ? { note: i.note } : {}), addedAt: i.addedAt.toISOString() })),
    };
  }
}
