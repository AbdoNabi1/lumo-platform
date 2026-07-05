export { wireCatalog } from "./composition";
export type { CatalogWiringDeps, WiredCatalog } from "./composition";
export { ProductController } from "./interfaces/product.controller";
export { CategoryController } from "./interfaces/category.controller";
export type { ControllerResponse } from "./interfaces/presenter";
export { Product } from "./domain/product";
export { Category } from "./domain/category";
export type { ProductRepository } from "./domain/product-repository";
export type { CategoryRepository } from "./domain/category-repository";
export {
  PrismaProductRepository,
  PrismaCategoryRepository,
  type PrismaCatalogRepositoryDeps,
} from "./infrastructure/prisma-catalog-repositories";
