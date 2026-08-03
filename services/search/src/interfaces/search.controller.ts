import type {
  AddSynonym,
  AddSynonymInput,
  AdvanceIndex,
  AdvanceIndexInput,
  CreateIndex,
  CreateIndexInput,
  IndexProduct,
  IndexProductInput,
  LogQuery,
  LogQueryInput,
  RemoveDocument,
  RemoveDocumentInput,
  UpsertSuggestion,
  UpsertSuggestionInput,
} from "../application/search.use-cases";
import { type ControllerResponse, present } from "./presenter";

export interface SearchControllerDeps {
  readonly createIndex: CreateIndex;
  readonly indexProduct: IndexProduct;
  readonly removeDocument: RemoveDocument;
  readonly addSynonym: AddSynonym;
  readonly upsertSuggestion: UpsertSuggestion;
  readonly logQuery: LogQuery;
  readonly advanceIndex: AdvanceIndex;
}

/** Framework-agnostic interface boundary for search use-cases (no HTTP server). */
export class SearchController {
  private readonly deps: SearchControllerDeps;

  constructor(deps: SearchControllerDeps) {
    this.deps = deps;
  }

  async create(input: CreateIndexInput): Promise<ControllerResponse> {
    return present(await this.deps.createIndex.execute(input), 201);
  }
  async indexDocument(input: IndexProductInput): Promise<ControllerResponse> {
    return present(await this.deps.indexProduct.execute(input), 200);
  }
  async removeDocument(input: RemoveDocumentInput): Promise<ControllerResponse> {
    return present(await this.deps.removeDocument.execute(input), 200);
  }
  async synonym(input: AddSynonymInput): Promise<ControllerResponse> {
    return present(await this.deps.addSynonym.execute(input), 200);
  }
  async suggestion(input: UpsertSuggestionInput): Promise<ControllerResponse> {
    return present(await this.deps.upsertSuggestion.execute(input), 200);
  }
  async query(input: LogQueryInput): Promise<ControllerResponse> {
    return present(await this.deps.logQuery.execute(input), 200);
  }
  async advance(input: AdvanceIndexInput): Promise<ControllerResponse> {
    return present(await this.deps.advanceIndex.execute(input), 200);
  }
}
