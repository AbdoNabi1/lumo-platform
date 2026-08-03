export { wireCatalog } from "./composition";
export type { CatalogWiringDeps, WiredCatalog } from "./composition";
export { ProductController } from "./interfaces/product.controller";
export { BrandController } from "./interfaces/brand.controller";
export { CategoryController } from "./interfaces/category.controller";
export { CollectionController } from "./interfaces/collection.controller";
export type { ControllerResponse } from "./interfaces/presenter";
export { Product } from "./domain/product";
export { Brand } from "./domain/brand";
export { Category } from "./domain/category";
export { Collection } from "./domain/collection";
export type { ProductRepository } from "./domain/product-repository";
export type { BrandRepository } from "./domain/brand-repository";
export type { CategoryRepository } from "./domain/category-repository";
export type { CollectionRepository } from "./domain/collection-repository";
export type { ProductDto, ListProductsInput, ListProductsOutput } from "./application/list-products.use-case";
export { GetProduct } from "./application/get-product.use-case";
export type { GetProductInput } from "./application/get-product.use-case";
export type {
  CategoryDto,
  ListCategoriesInput,
  ListCategoriesOutput,
} from "./application/list-categories.use-case";
export type {
  CollectionDto,
  ListCollectionsInput,
  ListCollectionsOutput,
} from "./application/list-collections.use-case";
export {
  PrismaProductRepository,
  PrismaBrandRepository,
  PrismaCategoryRepository,
  PrismaCollectionRepository,
  type PrismaCatalogRepositoryDeps,
} from "./infrastructure/prisma-catalog-repositories";
/** Canonical integration events Catalog publishes (runtime-verified by `catalogModule`). */
export { CATALOG_PUBLISHED_EVENTS } from "./infrastructure/catalog-event-translator";
