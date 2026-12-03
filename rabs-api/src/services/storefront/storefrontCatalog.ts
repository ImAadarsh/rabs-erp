/** Public storefront catalog: categories + product listing/search/detail with pricing, media and stock. */
import { In } from 'typeorm';
import { AppDataSource } from '@config/data-source.js';
import { CatalogItem } from '@entities/catalog/CatalogItem.js';
import { Variant } from '@entities/catalog/Variant.js';
import { ProductMedia } from '@entities/catalog/ProductMedia.js';
import { notFound, round2 } from './storefrontCore.js';

function itemPrice(item: CatalogItem): number {
  return round2(Number(item.storefrontPrice ?? item.sellingPrice ?? 0));
}

function itemCompareAt(item: CatalogItem): number | null {
  const v = item.storefrontCompareAtPrice;
  return v === null || v === undefined ? null : round2(Number(v));
}

function variantPrice(v: Variant, base: number): number {
  return round2(v.storefrontPrice !== null && v.storefrontPrice !== undefined ? Number(v.storefrontPrice) : base);
}

function variantCompareAt(v: Variant, baseCompare: number | null): number | null {
  const vv = v.storefrontCompareAtPrice;
  if (vv !== null && vv !== undefined) return round2(Number(vv));
  return baseCompare;
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}

function inPlaceholders(n: number): string {
  return Array(n).fill('?').join(',');
}

interface LoadedContext {
  mediaByItem: Map<string, ProductMedia[]>;
  variantsByItem: Map<string, Variant[]>;
  mediaByVariant: Map<string, ProductMedia[]>;
  stockByVariant: Map<string, number>;
}

export async function variantStockMap(orgId: string, variantIds: string[]): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (!variantIds.length) return map;
  const rows: any[] = await AppDataSource.query(
    `SELECT v.id AS variant_id, COALESCE(SUM(s.quantity_available), 0) AS available
       FROM variants v
       LEFT JOIN stock_items s ON s.variant_id = v.id
       LEFT JOIN warehouses w ON w.id = s.warehouse_id
       LEFT JOIN locations l ON l.id = w.location_id
       LEFT JOIN business_units b ON b.id = l.business_unit_id
      WHERE v.id IN (${inPlaceholders(variantIds.length)}) AND b.organization_id = ?
      GROUP BY v.id`,
    [...variantIds, orgId]
  );
  for (const r of rows) map.set(String(r.variant_id), Number(r.available || 0));
  return map;
}

async function loadContext(orgId: string, itemIds: string[]): Promise<LoadedContext> {
  const mediaByItem = new Map<string, ProductMedia[]>();
  const variantsByItem = new Map<string, Variant[]>();
  const mediaByVariant = new Map<string, ProductMedia[]>();

  if (itemIds.length) {
    const mediaRepo = AppDataSource.getRepository(ProductMedia);
    const media = await mediaRepo.find({
      where: { catalogItem: { id: In(itemIds) }, type: 'image' },
      order: { isPrimary: 'DESC', position: 'ASC', id: 'ASC' },
      loadRelationIds: true
    });
    for (const m of media) {
      const key = String((m as any).catalogItem);
      if (!mediaByItem.has(key)) mediaByItem.set(key, []);
      mediaByItem.get(key)!.push(m);
    }
  }

  if (itemIds.length) {
    const variantRepo = AppDataSource.getRepository(Variant);
    const variants = await variantRepo.find({
      where: { catalogItem: { id: In(itemIds) }, status: 'active' },
      order: { position: 'ASC', id: 'ASC' },
      loadRelationIds: true
    });
    const variantIds: string[] = [];
    for (const v of variants) {
      const key = String((v as any).catalogItem);
      if (!variantsByItem.has(key)) variantsByItem.set(key, []);
      variantsByItem.get(key)!.push(v);
      variantIds.push(String(v.id));
    }

    if (variantIds.length) {
      const mediaRepo = AppDataSource.getRepository(ProductMedia);
      const vmedia = await mediaRepo.find({
        where: { variant: { id: In(variantIds) }, type: 'image' },
        order: { position: 'ASC', id: 'ASC' },
        loadRelationIds: true
      });
      for (const m of vmedia) {
        const key = String((m as any).variant);
        if (!mediaByVariant.has(key)) mediaByVariant.set(key, []);
        mediaByVariant.get(key)!.push(m);
      }
    }
  }

  const allVariantIds = Array.from(variantsByItem.values()).flat().map((v) => String(v.id));
  const stockByVariant = await variantStockMap(orgId, allVariantIds);

  return { mediaByItem, variantsByItem, mediaByVariant, stockByVariant };
}

function mediaUrls(media: ProductMedia[]): string[] {
  return media.map((m) => m.url);
}

function productDto(item: CatalogItem, ctx: LoadedContext) {
  const base = itemPrice(item);
  const compare = itemCompareAt(item);
  const variants = (ctx.variantsByItem.get(String(item.id)) || []).map((v) => {
    const stock = ctx.stockByVariant.get(String(v.id)) ?? 0;
    const vImages = mediaUrls(ctx.mediaByVariant.get(String(v.id)) || []);
    return {
      id: String(v.id),
      variantSku: v.variantSku,
      name: v.name || item.name,
      options: {
        option1: v.option1Name ? { name: v.option1Name, value: v.option1Value } : null,
        option2: v.option2Name ? { name: v.option2Name, value: v.option2Value } : null,
        option3: v.option3Name ? { name: v.option3Name, value: v.option3Value } : null
      },
      price: variantPrice(v, base),
      compareAtPrice: variantCompareAt(v, compare),
      imageUrl: v.imageUrl || vImages[0] || null,
      images: vImages,
      availableStock: stock,
      inStock: stock > 0
    };
  });

  const itemImages = mediaUrls(ctx.mediaByItem.get(String(item.id)) || []);
  const fromPrice = variants.length ? Math.min(...variants.map((v) => v.price)) : base;
  const hasVariants = variants.length > 0;
  const totalStock = variants.length ? variants.reduce((s, v) => s + (v.availableStock || 0), 0) : null;

  return {
    id: String(item.id),
    sku: item.sku,
    name: item.name,
    slug: slugify(item.name),
    category: item.category,
    subCategory: item.subCategory,
    brand: item.brand,
    description: item.description,
    longDescription: item.longDescription,
    attributes: item.attributes,
    currency: item.currency,
    price: base,
    compareAtPrice: compare,
    fromPrice,
    primaryImage: itemImages[0] || null,
    images: itemImages,
    dimensions: {
      length: item.lengthValue,
      width: item.widthValue,
      height: item.heightValue,
      unit: item.dimensionUnit,
      weight: item.weightValue,
      weightUnit: item.weightUnit
    },
    hasVariants,
    availableStock: totalStock,
    inStock: hasVariants ? totalStock! > 0 : item.status === 'active',
    variants: hasVariants ? variants : undefined
  };
}

export interface ProductFilters {
  category?: string;
  subCategory?: string;
  brand?: string;
  q?: string;
  minPrice?: number;
  maxPrice?: number;
  sort?: 'featured' | 'price_asc' | 'price_desc' | 'newest' | 'name';
  page?: number;
  limit?: number;
}

export async function listCategories(orgId: string) {
  const rows: any[] = await AppDataSource.query(
    `SELECT category, sub_category AS subCategory, COUNT(*) AS count
       FROM catalog_items
      WHERE organization_id = ? AND storefront_visible = 1 AND status = 'active' AND deleted_at IS NULL
      GROUP BY category, sub_category
      ORDER BY category ASC, sub_category ASC`,
    [orgId]
  );
  return rows.map((r) => ({ category: r.category, subCategory: r.subCategory, count: Number(r.count) }));
}

export async function listProducts(orgId: string, filters: ProductFilters) {
  const page = Math.max(1, filters.page || 1);
  const limit = Math.min(100, Math.max(1, filters.limit || 24));
  const offset = (page - 1) * limit;

  const qb = AppDataSource.getRepository(CatalogItem)
    .createQueryBuilder('i')
    .where('i.organization = :orgId', { orgId })
    .andWhere('i.storefrontVisible = 1')
    .andWhere('i.status = :status', { status: 'active' });

  if (filters.category) qb.andWhere('i.category = :category', { category: filters.category });
  if (filters.subCategory) qb.andWhere('i.subCategory = :subCategory', { subCategory: filters.subCategory });
  if (filters.brand) qb.andWhere('i.brand = :brand', { brand: filters.brand });
  if (filters.q) {
    qb.andWhere('(i.name LIKE :q OR i.sku LIKE :q OR i.description LIKE :q OR i.brand LIKE :q OR i.category LIKE :q)', {
      q: `%${filters.q}%`
    });
  }
  if (filters.minPrice !== undefined) {
    qb.andWhere('(COALESCE(i.storefrontPrice, i.sellingPrice, 0) >= :minPrice)', { minPrice: filters.minPrice });
  }
  if (filters.maxPrice !== undefined) {
    qb.andWhere('(COALESCE(i.storefrontPrice, i.sellingPrice, 0) <= :maxPrice)', { maxPrice: filters.maxPrice });
  }

  const sort = filters.sort || 'featured';
  switch (sort) {
    case 'price_asc':
      qb.orderBy('COALESCE(i.storefrontPrice, i.sellingPrice, 0)', 'ASC');
      break;
    case 'price_desc':
      qb.orderBy('COALESCE(i.storefrontPrice, i.sellingPrice, 0)', 'DESC');
      break;
    case 'newest':
      qb.orderBy('i.createdAt', 'DESC');
      break;
    case 'name':
      qb.orderBy('i.name', 'ASC');
      break;
    default:
      qb.orderBy('i.storefrontSortOrder', 'ASC').addOrderBy('i.createdAt', 'DESC');
  }

  const [items, total] = await qb.skip(offset).take(limit).getManyAndCount();
  const ctx = await loadContext(orgId, items.map((i) => String(i.id)));
  return {
    items: items.map((i) => productDto(i, ctx)),
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit)
  };
}

export async function getProduct(orgId: string, id: string) {
  const item = await AppDataSource.getRepository(CatalogItem).findOne({
    where: { id: id as any, organization: { id: orgId }, storefrontVisible: true, status: 'active' }
  });
  if (!item) throw notFound('Product');
  const ctx = await loadContext(orgId, [String(item.id)]);
  return productDto(item, ctx);
}

export async function searchProducts(orgId: string, q: string, limit = 12) {
  return listProducts(orgId, { q, limit, sort: 'featured' });
}
