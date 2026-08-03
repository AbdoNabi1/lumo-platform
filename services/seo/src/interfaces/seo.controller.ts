import type {
  CreateRedirect,
  CreateRedirectInput,
  CreateSeoProfile,
  CreateSeoProfileInput,
  GenerateSitemap,
  GenerateSitemapInput,
  UpdateRedirect,
  UpdateRedirectInput,
  UpdateRobotsPolicy,
  UpdateRobotsPolicyInput,
  UpdateSeoProfile,
  UpdateSeoProfileInput,
} from "../application/seo.use-cases";
import { type ControllerResponse, present } from "./presenter";

export interface SeoControllerDeps {
  readonly createSeoProfile: CreateSeoProfile;
  readonly updateSeoProfile: UpdateSeoProfile;
  readonly createRedirect: CreateRedirect;
  readonly updateRedirect: UpdateRedirect;
  readonly generateSitemap: GenerateSitemap;
  readonly updateRobotsPolicy: UpdateRobotsPolicy;
}

/** Framework-agnostic interface boundary for SEO use-cases (no HTTP server). */
export class SeoController {
  private readonly deps: SeoControllerDeps;

  constructor(deps: SeoControllerDeps) {
    this.deps = deps;
  }

  async createSeoProfile(input: CreateSeoProfileInput): Promise<ControllerResponse> {
    return present(await this.deps.createSeoProfile.execute(input), 201);
  }
  async updateSeoProfile(input: UpdateSeoProfileInput): Promise<ControllerResponse> {
    return present(await this.deps.updateSeoProfile.execute(input), 200);
  }
  async createRedirect(input: CreateRedirectInput): Promise<ControllerResponse> {
    return present(await this.deps.createRedirect.execute(input), 201);
  }
  async updateRedirect(input: UpdateRedirectInput): Promise<ControllerResponse> {
    return present(await this.deps.updateRedirect.execute(input), 200);
  }
  async generateSitemap(input: GenerateSitemapInput): Promise<ControllerResponse> {
    return present(await this.deps.generateSitemap.execute(input), 200);
  }
  async updateRobotsPolicy(input: UpdateRobotsPolicyInput): Promise<ControllerResponse> {
    return present(await this.deps.updateRobotsPolicy.execute(input), 200);
  }
}
