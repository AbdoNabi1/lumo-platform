import { UniqueEntityId } from "@platform/domain";
import { Page, type PageKind, type PageSource, type PageStatus } from "../domain/page";
import { Template, type TemplateStatus } from "../domain/template";
import { RoutePath } from "../domain/value-objects/route-path";

export interface PageRow {
  readonly id: string;
  readonly key: string;
  readonly path: string;
  readonly kind: string;
  readonly experienceRef: string | null;
  readonly seoRef: string | null;
  readonly themeRef: string | null;
  readonly localeRef: string | null;
  readonly templateRef: string | null;
  readonly status: string;
  readonly source: string;
  readonly version: number;
}

export interface TemplateRow {
  readonly id: string;
  readonly key: string;
  readonly name: string;
  readonly kind: string;
  readonly experienceRef: string | null;
  readonly status: string;
  readonly version: number;
}

/** Persistence ↔ aggregate mapping for {@link Page}. */
export class PageMapper {
  static toDomain(row: PageRow): Page {
    return Page.reconstitute(UniqueEntityId.from(row.id), {
      key: row.key, path: RoutePath.from(row.path), kind: row.kind as PageKind, experienceRef: row.experienceRef, seoRef: row.seoRef,
      themeRef: row.themeRef, localeRef: row.localeRef, templateRef: row.templateRef, status: row.status as PageStatus, source: row.source as PageSource, version: row.version,
    });
  }

  static toRow(page: Page, tenantId: string) {
    return { id: page.id.toString(), tenantId, version: 1, key: page.key, kind: page.kind, source: page.source, ...PageMapper.fields(page) };
  }

  static toUpdate(page: Page) {
    return PageMapper.fields(page);
  }

  private static fields(page: Page) {
    return { path: page.path.value, experienceRef: page.experienceRef, seoRef: page.seoRef, themeRef: page.themeRef, localeRef: page.localeRef, templateRef: page.templateRef, status: page.status };
  }
}

/** Persistence ↔ aggregate mapping for {@link Template}. */
export class TemplateMapper {
  static toDomain(row: TemplateRow): Template {
    return Template.reconstitute(UniqueEntityId.from(row.id), { key: row.key, name: row.name, kind: row.kind as PageKind, experienceRef: row.experienceRef, status: row.status as TemplateStatus, version: row.version });
  }

  static toRow(template: Template, tenantId: string) {
    return { id: template.id.toString(), tenantId, version: 1, key: template.key, kind: template.kind, ...TemplateMapper.fields(template) };
  }

  static toUpdate(template: Template) {
    return TemplateMapper.fields(template);
  }

  private static fields(template: Template) {
    return { name: template.name, experienceRef: template.experienceRef, status: template.status };
  }
}
