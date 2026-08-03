import type {
  CloseFiscalPeriodInput,
  CreateAccountInput,
  CreateBudgetInput,
  CreateCostCenterInput,
  CreateExpenseCategoryInput,
  DefineTaxProfileInput,
  FinanceController,
  GenerateForecastInput,
  GetReadModelInput,
  ListReadModelInput,
  OpenFiscalPeriodInput,
  QueryReadModelInput,
  RecordExpenseInput,
  RecordManualAdjustmentInput,
  ReviseBudgetInput,
  SetExchangeRateInput,
  SetProductCostInput,
  StatementQueryInput,
} from "@platform/finance";
import type { Principal } from "@platform/contracts";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

/** Input carried by the client — the acting `subject` is always derived from the principal, never the body. */
type ClientInput<T> = Omit<T, "subject">;

export interface FinanceAdminControllerDeps {
  readonly finance: FinanceController;
  readonly guard: AdminGuard;
}

/**
 * Wires the Finance admin screen to the Finance context (ADR-0024). Pure delegation — every action
 * authorizes the acting principal first (AdminGuard: RBAC + immutable audit, ADR-0007/0009), then
 * derives `subject` from the principal (never trusts a client-supplied subject) and delegates to the
 * Finance controller. Mutations require `finance:manage`; reads require `finance:read`. No business
 * behaviour is added here.
 */
export class FinanceAdminController {
  private readonly finance: FinanceController;
  private readonly guard: AdminGuard;

  constructor(deps: FinanceAdminControllerDeps) {
    this.finance = deps.finance;
    this.guard = deps.guard;
  }

  private with<T>(principal: Principal, input: ClientInput<T>): T {
    return { ...input, subject: principal.id } as T;
  }

  // ---- reference data (finance:manage) ----
  async createAccount(principal: Principal, input: ClientInput<CreateAccountInput>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "finance:manage");
    if (denied) return denied;
    return this.finance.createAccount(this.with(principal, input));
  }
  async createCostCenter(principal: Principal, input: ClientInput<CreateCostCenterInput>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "finance:manage");
    if (denied) return denied;
    return this.finance.createCostCenter(this.with(principal, input));
  }
  async createExpenseCategory(principal: Principal, input: ClientInput<CreateExpenseCategoryInput>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "finance:manage");
    if (denied) return denied;
    return this.finance.createExpenseCategory(this.with(principal, input));
  }
  async defineTaxProfile(principal: Principal, input: ClientInput<DefineTaxProfileInput>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "finance:manage");
    if (denied) return denied;
    return this.finance.defineTaxProfile(this.with(principal, input));
  }
  async openFiscalPeriod(principal: Principal, input: ClientInput<OpenFiscalPeriodInput>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "finance:manage");
    if (denied) return denied;
    return this.finance.openFiscalPeriod(this.with(principal, input));
  }

  // ---- historical (finance:manage) ----
  async setExchangeRate(principal: Principal, input: ClientInput<SetExchangeRateInput>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "finance:manage");
    if (denied) return denied;
    return this.finance.setExchangeRate(this.with(principal, input));
  }
  async setProductCost(principal: Principal, input: ClientInput<SetProductCostInput>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "finance:manage");
    if (denied) return denied;
    return this.finance.setProductCost(this.with(principal, input));
  }

  // ---- expense / budget (finance:manage) ----
  async recordExpense(principal: Principal, input: ClientInput<RecordExpenseInput>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "finance:manage");
    if (denied) return denied;
    return this.finance.recordExpense(this.with(principal, input));
  }
  async createBudget(principal: Principal, input: ClientInput<CreateBudgetInput>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "finance:manage");
    if (denied) return denied;
    return this.finance.createBudget(this.with(principal, input));
  }
  async reviseBudget(principal: Principal, input: ClientInput<ReviseBudgetInput>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "finance:manage");
    if (denied) return denied;
    return this.finance.reviseBudget(this.with(principal, input));
  }

  // ---- ledger (finance:manage) ----
  async recordManualAdjustment(principal: Principal, input: ClientInput<RecordManualAdjustmentInput>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "finance:manage");
    if (denied) return denied;
    return this.finance.recordManualAdjustment(this.with(principal, input));
  }
  async closeFiscalPeriod(principal: Principal, input: ClientInput<CloseFiscalPeriodInput>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "finance:manage");
    if (denied) return denied;
    return this.finance.closeFiscalPeriod(this.with(principal, input));
  }

  // ---- reads (finance:read) ----
  async generateForecast(principal: Principal, input: ClientInput<GenerateForecastInput>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "finance:read");
    if (denied) return denied;
    return this.finance.generateForecast(this.with(principal, input));
  }
  async trialBalance(principal: Principal, input: ClientInput<StatementQueryInput>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "finance:read");
    if (denied) return denied;
    return this.finance.trialBalance(this.with(principal, input));
  }
  async incomeStatement(principal: Principal, input: ClientInput<StatementQueryInput>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "finance:read");
    if (denied) return denied;
    return this.finance.incomeStatement(this.with(principal, input));
  }
  async balanceSheet(principal: Principal, input: ClientInput<StatementQueryInput>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "finance:read");
    if (denied) return denied;
    return this.finance.balanceSheet(this.with(principal, input));
  }
  async getReadModel(principal: Principal, input: ClientInput<GetReadModelInput>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "finance:read");
    if (denied) return denied;
    return this.finance.getReadModel(this.with(principal, input));
  }
  async listReadModel(principal: Principal, input: ClientInput<ListReadModelInput>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "finance:read");
    if (denied) return denied;
    return this.finance.listReadModel(this.with(principal, input));
  }
  async queryReadModel(principal: Principal, input: ClientInput<QueryReadModelInput>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "finance:read");
    if (denied) return denied;
    return this.finance.queryReadModel(this.with(principal, input));
  }
}
