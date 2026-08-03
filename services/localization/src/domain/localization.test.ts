import { describe, expect, it } from "vitest";
import { BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { Locale } from "./locale";
import { TranslationSet } from "./translation-set";
import { LocaleCode } from "./value-objects/locale-code";

const AT = new Date("2026-07-13T00:00:00.000Z");

function code(v: string): LocaleCode {
  const c = LocaleCode.create(v);
  if (!c.ok) throw new Error("fixture");
  return c.value;
}

describe("LocaleCode", () => {
  it("validates BCP-47-ish format", () => {
    expect(LocaleCode.create("en-US").ok).toBe(true);
    expect(LocaleCode.create("english").ok).toBe(false);
  });
});

describe("Locale", () => {
  it("registers active and protects the default from being disabled", () => {
    const l = Locale.create(UniqueEntityId.from("l1"), code("en-US"), "English (US)", "ltr", "e0", AT);
    l.pullDomainEvents();
    l.makeDefault("e1", AT);
    expect(l.isDefault).toBe(true);
    expect(() => l.disable("e2", AT)).toThrow(BusinessRuleError);
  });
});

describe("TranslationSet", () => {
  function set(): TranslationSet {
    const s = TranslationSet.create(UniqueEntityId.from("s1"), "storefront.home", "en-US", "e0", AT);
    s.pullDomainEvents();
    return s;
  }

  it("upserts entries and resolves via the fallback chain", () => {
    const s = set();
    s.upsert("hero.title", "en-US", "Welcome", "e1", AT);
    s.setFallbackChain(["fr-FR", "en-US"], "e2", AT);
    expect(s.resolve("hero.title", "fr-FR")).toBe("Welcome"); // falls back to en-US
    expect(s.resolve("missing", "fr-FR")).toBeNull();
  });

  it("advances a translation through review and publishes reviewed entries", () => {
    const s = set();
    s.upsert("hero.title", "en-US", "Welcome", "e1", AT);
    s.advance("hero.title", "en-US", "translated", "e2", AT);
    s.advance("hero.title", "en-US", "reviewed", "e3", AT);
    s.publish("e4", AT);
    expect(s.translations[0]?.status.value).toBe("published");
    expect(() => s.advance("missing", "en-US", "translated", "e5", AT)).toThrow(BusinessRuleError);
  });
});
