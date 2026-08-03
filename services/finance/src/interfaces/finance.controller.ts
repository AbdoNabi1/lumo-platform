import type {
  CreateAccount,
  CreateAccountInput,
  CreateCostCenter,
  CreateCostCenterInput,
  CreateExpenseCategory,
  CreateExpenseCategoryInput,
  DefineTaxProfile,
  DefineTaxProfileInput,
  DefineShippingRateCard,
  DefineShippingRateCardInput,
  OpenFiscalPeriod,
  OpenFiscalPeriodInput,
} from "../application/reference-data.commands";
import type {
  SetExchangeRate,
  SetExchangeRateInput,
  SetProductCost,
  SetProductCostInput,
} from "../application/historical.commands";
import type {
  CreateBudget,
  CreateBudgetInput,
  RecordExpense,
  RecordExpenseInput,
  ReviseBudget,
  ReviseBudgetInput,
} from "../application/expense-budget.commands";
import type {
  CloseFiscalPeriod,
  CloseFiscalPeriodInput,
  RecordManualAdjustment,
  RecordManualAdjustmentInput,
} from "../application/ledger.commands";
import type { GenerateForecast, GenerateForecastInput } from "../application/forecast.command";
import type {
  BalanceSheetQuery,
  IncomeStatementQuery,
  StatementQueryInput,
  TrialBalanceQuery,
} from "../application/queries";
import type {
  GetReadModel,
  GetReadModelInput,
  ListReadModel,
  ListReadModelInput,
  QueryReadModel,
  QueryReadModelInput,
} from "../application/read-model.queries";
import { type ControllerResponse, present } from "./presenter";

export interface FinanceControllerDeps {
  readonly createAccount: CreateAccount;
  readonly createCostCenter: CreateCostCenter;
  readonly createExpenseCategory: CreateExpenseCategory;
  readonly defineTaxProfile: DefineTaxProfile;
  readonly defineShippingRateCard: DefineShippingRateCard;
  readonly openFiscalPeriod: OpenFiscalPeriod;
  readonly setExchangeRate: SetExchangeRate;
  readonly setProductCost: SetProductCost;
  readonly recordExpense: RecordExpense;
  readonly createBudget: CreateBudget;
  readonly reviseBudget: ReviseBudget;
  readonly recordManualAdjustment: RecordManualAdjustment;
  readonly closeFiscalPeriod: CloseFiscalPeriod;
  readonly generateForecast: GenerateForecast;
  readonly trialBalance: TrialBalanceQuery;
  readonly incomeStatement: IncomeStatementQuery;
  readonly balanceSheet: BalanceSheetQuery;
  readonly getReadModel: GetReadModel<unknown>;
  readonly listReadModel: ListReadModel<unknown>;
  readonly queryReadModel: QueryReadModel<unknown>;
}

/**
 * Framework-agnostic interface boundary for the Finance use cases (no HTTP server). Pure delegation:
 * each method executes a use case and `present`s the `Result` — **no business logic** here (that lives
 * in the application + domain layers). Authorization/audit/tenant are enforced by the use cases (Security
 * port) and, at the HTTP edge, by the admin guard; this layer only shapes the transport response.
 */
export class FinanceController {
  private readonly deps: FinanceControllerDeps;

  constructor(deps: FinanceControllerDeps) {
    this.deps = deps;
  }

  // ---- reference data (mutations) ----
  async createAccount(input: CreateAccountInput): Promise<ControllerResponse> {
    return present(await this.deps.createAccount.execute(input), 201);
  }
  async createCostCenter(input: CreateCostCenterInput): Promise<ControllerResponse> {
    return present(await this.deps.createCostCenter.execute(input), 201);
  }
  async createExpenseCategory(input: CreateExpenseCategoryInput): Promise<ControllerResponse> {
    return present(await this.deps.createExpenseCategory.execute(input), 201);
  }
  async defineTaxProfile(input: DefineTaxProfileInput): Promise<ControllerResponse> {
    return present(await this.deps.defineTaxProfile.execute(input), 201);
  }
  async defineShippingRateCard(input: DefineShippingRateCardInput): Promise<ControllerResponse> {
    return present(await this.deps.defineShippingRateCard.execute(input), 201);
  }
  async openFiscalPeriod(input: OpenFiscalPeriodInput): Promise<ControllerResponse> {
    return present(await this.deps.openFiscalPeriod.execute(input), 201);
  }

  // ---- historical (immutable, append-only) ----
  async setExchangeRate(input: SetExchangeRateInput): Promise<ControllerResponse> {
    return present(await this.deps.setExchangeRate.execute(input), 201);
  }
  async setProductCost(input: SetProductCostInput): Promise<ControllerResponse> {
    return present(await this.deps.setProductCost.execute(input), 201);
  }

  // ---- expense / budget ----
  async recordExpense(input: RecordExpenseInput): Promise<ControllerResponse> {
    return present(await this.deps.recordExpense.execute(input), 201);
  }
  async createBudget(input: CreateBudgetInput): Promise<ControllerResponse> {
    return present(await this.deps.createBudget.execute(input), 201);
  }
  async reviseBudget(input: ReviseBudgetInput): Promise<ControllerResponse> {
    return present(await this.deps.reviseBudget.execute(input), 200);
  }

  // ---- ledger ----
  async recordManualAdjustment(input: RecordManualAdjustmentInput): Promise<ControllerResponse> {
    return present(await this.deps.recordManualAdjustment.execute(input), 201);
  }
  async closeFiscalPeriod(input: CloseFiscalPeriodInput): Promise<ControllerResponse> {
    return present(await this.deps.closeFiscalPeriod.execute(input), 200);
  }

  // ---- AI (proposes-only) ----
  async generateForecast(input: GenerateForecastInput): Promise<ControllerResponse> {
    return present(await this.deps.generateForecast.execute(input), 200);
  }

  // ---- statements (read) ----
  async trialBalance(input: StatementQueryInput): Promise<ControllerResponse> {
    return present(await this.deps.trialBalance.execute(input), 200);
  }
  async incomeStatement(input: StatementQueryInput): Promise<ControllerResponse> {
    return present(await this.deps.incomeStatement.execute(input), 200);
  }
  async balanceSheet(input: StatementQueryInput): Promise<ControllerResponse> {
    return present(await this.deps.balanceSheet.execute(input), 200);
  }

  // ---- read models (read) ----
  async getReadModel(input: GetReadModelInput): Promise<ControllerResponse> {
    return present(await this.deps.getReadModel.execute(input), 200);
  }
  async listReadModel(input: ListReadModelInput): Promise<ControllerResponse> {
    return present(await this.deps.listReadModel.execute(input), 200);
  }
  async queryReadModel(input: QueryReadModelInput): Promise<ControllerResponse> {
    return present(await this.deps.queryReadModel.execute(input), 200);
  }
}
