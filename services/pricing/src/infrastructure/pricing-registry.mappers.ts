import { UniqueEntityId } from "@platform/domain";
import { PricingRule, type PricingRuleKind } from "../domain/pricing-rule";
import { TaxClass } from "../domain/tax-class";

export interface TaxClassRow {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly version: number;
}

export interface PricingRuleRow {
  readonly id: string;
  readonly priceListRef: string;
  readonly kind: string;
  readonly value: number;
  readonly priority: number;
  readonly active: boolean;
  readonly version: number;
}

/** Persistence ↔ aggregate mapping for {@link TaxClass}. Mapping only — no I/O. */
export class TaxClassMapper {
  static toRow(taxClass: TaxClass, tenantId: string) {
    return {
      id: taxClass.id.toString(),
      tenantId,
      code: taxClass.code,
      name: taxClass.name,
      version: 1,
    };
  }

  static toDomain(row: TaxClassRow): TaxClass {
    return TaxClass.reconstitute(UniqueEntityId.from(row.id), row.code, row.name, row.version);
  }
}

/** Persistence ↔ aggregate mapping for {@link PricingRule}. Mapping only — no I/O. */
export class PricingRuleMapper {
  static toRow(rule: PricingRule, tenantId: string) {
    return {
      id: rule.id.toString(),
      tenantId,
      priceListRef: rule.priceListRef,
      kind: rule.kind,
      value: rule.value,
      priority: rule.priority,
      active: rule.active,
      version: 1,
    };
  }

  static toDomain(row: PricingRuleRow): PricingRule {
    return PricingRule.reconstitute(
      UniqueEntityId.from(row.id),
      row.priceListRef,
      row.kind as PricingRuleKind,
      row.value,
      row.priority,
      row.active,
      row.version,
    );
  }
}
