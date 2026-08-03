import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, BusinessRuleError, NotFoundError } from "@platform/utils";
import { Redirect } from "../domain/redirect";
import { RobotsPolicy, type RobotsRule } from "../domain/robots-policy";
import { SeoProfile } from "../domain/seo-profile";
import { Sitemap } from "../domain/sitemap";
import type { RedirectRepository, RobotsPolicyRepository, SeoProfileRepository, SitemapRepository } from "../domain/repositories";
import { SitemapEntry, type RedirectKind } from "../domain/value-objects/seo";

export interface SeoDeps {
  readonly profiles: SeoProfileRepository;
  readonly redirects: RedirectRepository;
  readonly sitemaps: SitemapRepository;
  readonly robots: RobotsPolicyRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface SeoProfileOutput {
  readonly targetRef: string;
  readonly status: string;
  readonly robots: string;
}

function presentProfile(p: SeoProfile): SeoProfileOutput {
  return { targetRef: p.targetRef, status: p.status, robots: p.robots.content };
}

export interface CreateSeoProfileInput {
  readonly targetRef: string;
  readonly title: string;
  readonly description: string;
}

/** Creates an SEO profile for a target ref (idempotent per target). */
export class CreateSeoProfile implements UseCase<CreateSeoProfileInput, SeoProfileOutput, DomainError> {
  constructor(private readonly deps: SeoDeps) {}
  async execute(input: CreateSeoProfileInput): Promise<Result<SeoProfileOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<SeoProfileOutput, DomainError>>(async (tx) => {
      const existing = await this.deps.profiles.findByTargetRef(input.targetRef, tx);
      if (existing !== null) return ok(presentProfile(existing));
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let profile: SeoProfile;
      try {
        profile = SeoProfile.create(id, input.targetRef, input.title, input.description, this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.profiles.save(profile, tx);
      return ok(presentProfile(profile));
    });
  }
}

export interface UpdateSeoProfileInput {
  readonly targetRef: string;
  readonly title?: string;
  readonly description?: string;
  readonly canonicalUrl?: string | null;
  readonly robots?: { readonly index: boolean; readonly follow: boolean };
  readonly openGraph?: Readonly<Record<string, string>>;
  readonly twitter?: Readonly<Record<string, string>>;
  readonly jsonLd?: string | null;
  readonly localeRef?: string;
  readonly publish?: boolean;
}

/** Updates SEO metadata on a profile (meta/canonical/robots/OG/Twitter/JSON-LD/localize), optionally publishing. */
export class UpdateSeoProfile implements UseCase<UpdateSeoProfileInput, SeoProfileOutput, DomainError> {
  constructor(private readonly deps: SeoDeps) {}
  async execute(input: UpdateSeoProfileInput): Promise<Result<SeoProfileOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<SeoProfileOutput, DomainError>>(async (tx) => {
      const profile = await this.deps.profiles.findByTargetRef(input.targetRef, tx);
      if (profile === null) return err(new NotFoundError("SEO profile not found"));
      const eid = (): string => this.deps.idGenerator.generate();
      const now = this.deps.clock.now();
      try {
        if (input.title !== undefined || input.description !== undefined) profile.setMeta(input.title ?? profile.title, input.description ?? profile.description, eid(), now);
        if (input.canonicalUrl !== undefined) profile.setCanonical(input.canonicalUrl, eid(), now);
        if (input.robots !== undefined) profile.setRobots(input.robots.index, input.robots.follow, eid(), now);
        if (input.openGraph !== undefined) profile.setOpenGraph(input.openGraph, eid(), now);
        if (input.twitter !== undefined) profile.setTwitter(input.twitter, eid(), now);
        if (input.jsonLd !== undefined) profile.setJsonLd(input.jsonLd, eid(), now);
        if (input.localeRef !== undefined) profile.localize(input.localeRef, eid(), now);
        if (input.publish === true) profile.publish(eid(), now);
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.profiles.save(profile, tx);
      return ok(presentProfile(profile));
    });
  }
}

export interface RedirectOutput {
  readonly fromPath: string;
  readonly toPath: string;
  readonly statusCode: number;
  readonly status: string;
}

function presentRedirect(r: Redirect): RedirectOutput {
  return { fromPath: r.fromPath, toPath: r.toPath, statusCode: r.statusCode, status: r.status };
}

export interface CreateRedirectInput {
  readonly fromPath: string;
  readonly toPath: string;
  readonly kind?: RedirectKind;
}

/** Creates a redirect rule (idempotent per from-path). */
export class CreateRedirect implements UseCase<CreateRedirectInput, RedirectOutput, DomainError> {
  constructor(private readonly deps: SeoDeps) {}
  async execute(input: CreateRedirectInput): Promise<Result<RedirectOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<RedirectOutput, DomainError>>(async (tx) => {
      const existing = await this.deps.redirects.findByFromPath(input.fromPath, tx);
      if (existing !== null) return ok(presentRedirect(existing));
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let redirect: Redirect;
      try {
        redirect = Redirect.create(id, input.fromPath, input.toPath, input.kind ?? "permanent", this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.redirects.save(redirect, tx);
      return ok(presentRedirect(redirect));
    });
  }
}

export interface UpdateRedirectInput {
  readonly fromPath: string;
  readonly to: "retarget" | "disable" | "enable";
  readonly toPath?: string;
  readonly kind?: RedirectKind;
}

/** Retargets / disables / enables a redirect. */
export class UpdateRedirect implements UseCase<UpdateRedirectInput, RedirectOutput, DomainError> {
  constructor(private readonly deps: SeoDeps) {}
  async execute(input: UpdateRedirectInput): Promise<Result<RedirectOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<RedirectOutput, DomainError>>(async (tx) => {
      const redirect = await this.deps.redirects.findByFromPath(input.fromPath, tx);
      if (redirect === null) return err(new NotFoundError("Redirect not found"));
      const now = this.deps.clock.now();
      try {
        if (input.to === "retarget") redirect.retarget(input.toPath ?? redirect.toPath, input.kind ?? redirect.kind, this.deps.idGenerator.generate(), now);
        else if (input.to === "disable") redirect.disable(this.deps.idGenerator.generate(), now);
        else if (input.to === "enable") redirect.enable(this.deps.idGenerator.generate(), now);
        else throw new BusinessRuleError(`"${input.to as string}" is not a permitted redirect action`);
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.redirects.save(redirect, tx);
      return ok(presentRedirect(redirect));
    });
  }
}

export interface SitemapOutput {
  readonly key: string;
  readonly entryCount: number;
}

export interface GenerateSitemapInput {
  readonly key: string;
  readonly localeRef?: string;
  readonly entries: readonly { readonly loc: string; readonly changefreq?: string; readonly priority?: number; readonly lastmod?: string }[];
}

/** Generates (or regenerates) a sitemap from a fresh set of entries. Replay-safe (full replace). */
export class GenerateSitemap implements UseCase<GenerateSitemapInput, SitemapOutput, DomainError> {
  constructor(private readonly deps: SeoDeps) {}
  async execute(input: GenerateSitemapInput): Promise<Result<SitemapOutput, DomainError>> {
    const entries: SitemapEntry[] = [];
    for (const raw of input.entries) {
      const entry = SitemapEntry.create(raw.loc, { ...(raw.changefreq !== undefined ? { changefreq: raw.changefreq } : {}), ...(raw.priority !== undefined ? { priority: raw.priority } : {}), ...(raw.lastmod !== undefined ? { lastmod: raw.lastmod } : {}) });
      if (!entry.ok) return err(entry.error);
      entries.push(entry.value);
    }
    return this.deps.unitOfWork.run<Result<SitemapOutput, DomainError>>(async (tx) => {
      let sitemap = await this.deps.sitemaps.findByKey(input.key, tx);
      if (sitemap === null) {
        const id = UniqueEntityId.from(this.deps.idGenerator.generate());
        try {
          sitemap = Sitemap.create(id, input.key, input.localeRef ?? null, this.deps.idGenerator.generate(), this.deps.clock.now());
        } catch (error) {
          if (isDomainError(error)) return err(error);
          throw error;
        }
      }
      sitemap.generate(entries, this.deps.clock.now(), this.deps.idGenerator.generate(), this.deps.clock.now());
      await this.deps.sitemaps.save(sitemap, tx);
      return ok({ key: sitemap.key, entryCount: sitemap.entries.length });
    });
  }
}

export interface UpdateRobotsPolicyInput {
  readonly key: string;
  readonly rules: readonly RobotsRule[];
  readonly sitemapUrl?: string;
}

/** Creates or updates the robots policy for a key. */
export class UpdateRobotsPolicy implements UseCase<UpdateRobotsPolicyInput, { readonly key: string; readonly ruleCount: number }, DomainError> {
  constructor(private readonly deps: SeoDeps) {}
  async execute(input: UpdateRobotsPolicyInput): Promise<Result<{ readonly key: string; readonly ruleCount: number }, DomainError>> {
    return this.deps.unitOfWork.run<Result<{ readonly key: string; readonly ruleCount: number }, DomainError>>(async (tx) => {
      let policy = await this.deps.robots.findByKey(input.key, tx);
      try {
        if (policy === null) policy = RobotsPolicy.create(UniqueEntityId.from(this.deps.idGenerator.generate()), input.key, this.deps.idGenerator.generate(), this.deps.clock.now());
        policy.update(input.rules, input.sitemapUrl ?? null, this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.robots.save(policy, tx);
      return ok({ key: policy.key, ruleCount: policy.rules.length });
    });
  }
}
