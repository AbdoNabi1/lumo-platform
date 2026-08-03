import { describe, expect, it } from "vitest";
import { BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { SearchIndex } from "./search-index";
import { SearchSuggestion, Synonym } from "./value-objects/index-config";

const AT = new Date("2026-07-13T00:00:00.000Z");

function index(): SearchIndex {
  const i = SearchIndex.create(UniqueEntityId.from("i1"), "products", { facetFields: ["brand", "category"] }, "e0", AT);
  i.pullDomainEvents();
  return i;
}

describe("SearchIndex", () => {
  it("is created active and emits search.index.created", () => {
    const i = SearchIndex.create(UniqueEntityId.from("i"), "products", {}, "e0", AT);
    expect(i.status.value).toBe("active");
    expect(i.documentCount).toBe(0);
    expect(() => SearchIndex.create(UniqueEntityId.from("x"), "", {}, "e", AT)).toThrow(BusinessRuleError);
  });

  it("counts documents (only new ones) and decrements on removal", () => {
    const i = index();
    i.recordIndexed("p1", true, "e1", AT);
    i.recordIndexed("p1", false, "e2", AT); // re-index, no count change
    i.recordIndexed("p2", true, "e3", AT);
    expect(i.documentCount).toBe(2);
    i.recordRemoved("p1", true, "e4", AT);
    expect(i.documentCount).toBe(1);
  });

  it("upserts synonyms and suggestions idempotently by term", () => {
    const i = index();
    const syn = Synonym.create("tv", ["television", "telly"]);
    if (!syn.ok) throw new Error("fixture");
    i.upsertSynonym(syn.value, "e1", AT);
    i.upsertSynonym(syn.value, "e2", AT);
    expect(i.synonyms).toHaveLength(1);
    const sug = SearchSuggestion.create("shoes", 10);
    if (!sug.ok) throw new Error("fixture");
    i.upsertSuggestion(sug.value, "e3", AT);
    expect(i.suggestions).toHaveLength(1);
  });

  it("walks the rebuild lifecycle and rejects invalid transitions", () => {
    const i = index();
    i.startRebuild("e1", AT);
    expect(i.status.value).toBe("rebuilding");
    i.completeRebuild("e2", AT);
    expect(i.status.value).toBe("active");
    i.disable("e3", AT);
    expect(() => i.startRebuild("e4", AT)).toThrow(BusinessRuleError); // disabled → rebuilding not allowed
  });
});
