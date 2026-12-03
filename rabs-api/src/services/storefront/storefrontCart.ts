/** Storefront shopping cart (guest via session, or customer via userId). */
import { In, IsNull } from 'typeorm';
import type { FindOptionsWhere } from 'typeorm';
import { AppDataSource } from '@config/data-source.js';
import { StorefrontCart } from '@entities/storefront/StorefrontCart.js';
import { StorefrontCartItem } from '@entities/storefront/StorefrontCartItem.js';
import { CatalogItem } from '@entities/catalog/CatalogItem.js';
import { Variant } from '@entities/catalog/Variant.js';
import { ProductMedia } from '@entities/catalog/ProductMedia.js';
import { variantStockMap } from './storefrontCatalog.js';
import { bad, notFound, round2 } from './storefrontCore.js';

export interface CartIdentity {
  orgId: string;
  userId?: string | null;
  sessionId?: string | null;
}

function cartWhere(identity: CartIdentity): FindOptionsWhere<StorefrontCart> {
  if (identity.userId) return { organizationId: identity.orgId, userId: identity.userId };
  return { organizationId: identity.orgId, sessionId: identity.sessionId || IsNull() };
}

async function getOrCreateCart(identity: CartIdentity): Promise<StorefrontCart> {
  const repo = AppDataSource.getRepository(StorefrontCart);
  let cart = await repo.findOne({ where: cartWhere(identity) });
  if (!cart) {
    cart = await repo.save(
      repo.create({
        organizationId: identity.orgId,
        userId: identity.userId || null,
        sessionId: identity.userId ? null : identity.sessionId || null,
        currency: 'GBP'
      })
    );
  }
  return cart;
}

function variantPriceFor(v: Variant | null, base: number): number {
  return round2(v && v.storefrontPrice !== null && v.storefrontPrice !== undefined ? Number(v.storefrontPrice) : base);
}

export async function getCart(identity: CartIdentity) {
  const cart = await AppDataSource.getRepository(StorefrontCart).findOne({ where: cartWhere(identity) });
  if (!cart) return { id: null, items: [], count: 0, subtotal: 0 };

  const lines = await AppDataSource.getRepository(StorefrontCartItem).find({
    where: { cartId: cart.id as any },
    order: { id: 'ASC' }
  });

  const itemIds = Array.from(new Set(lines.map((l) => l.catalogItemId)));
  const variantIds = Array.from(new Set(lines.map((l) => l.variantId).filter((v): v is string => !!v)));

  const items = itemIds.length
    ? await AppDataSource.getRepository(CatalogItem).find({ where: { id: In(itemIds) } })
    : [];
  const variants = variantIds.length ? await AppDataSource.getRepository(Variant).find({ where: { id: In(variantIds) } }) : [];

  const itemMap = new Map(items.map((i) => [String(i.id), i]));
  const variantMap = new Map(variants.map((v) => [String(v.id), v]));

  // Primary image per item.
  const media = itemIds.length
    ? await AppDataSource.getRepository(ProductMedia).find({
        where: { catalogItem: { id: In(itemIds) }, type: 'image', isPrimary: true },
        loadRelationIds: true
      })
    : [];
  const primaryByItem = new Map<string, string>();
  for (const m of media) {
    const key = String((m as any).catalogItem);
    if (!primaryByItem.has(key)) primaryByItem.set(key, m.url);
  }

  const stock = await variantStockMap(identity.orgId, variantIds);

  const resolved = lines.map((l) => {
    const item = itemMap.get(String(l.catalogItemId));
    const variant = l.variantId ? variantMap.get(String(l.variantId)) : null;
    const base = item ? round2(Number(item.storefrontPrice ?? item.sellingPrice ?? 0)) : 0;
    const price = variantPriceFor(variant || null, base);
    const compareAt = item?.storefrontCompareAtPrice != null ? round2(Number(item.storefrontCompareAtPrice)) : null;
    const availableStock = l.variantId ? stock.get(String(l.variantId)) ?? 0 : null;
    const image = variant?.imageUrl || primaryByItem.get(String(l.catalogItemId)) || null;

    return {
      id: String(l.id),
      catalogItemId: String(l.catalogItemId),
      variantId: l.variantId ? String(l.variantId) : null,
      name: item?.name || 'Item',
      variantName: variant?.name || null,
      sku: variant?.variantSku || item?.sku || '',
      quantity: l.quantity,
      unitPrice: price,
      compareAtPrice: compareAt,
      lineTotal: round2(price * l.quantity),
      image,
      options: l.options,
      availableStock,
      inStock: l.variantId ? (stock.get(String(l.variantId)) ?? 0) >= l.quantity : item?.status === 'active'
    };
  });

  const subtotal = round2(resolved.reduce((s, r) => s + r.lineTotal, 0));
  return { id: String(cart.id), items: resolved, count: resolved.reduce((s, r) => s + r.quantity, 0), subtotal };
}

export async function addItem(
  identity: CartIdentity,
  input: { catalogItemId: string; variantId?: string | null; quantity?: number; options?: Record<string, any> | null }
) {
  const quantity = Math.max(1, Math.floor(input.quantity || 1));
  const item = await AppDataSource.getRepository(CatalogItem).findOne({
    where: { id: input.catalogItemId as any, organization: { id: identity.orgId }, status: 'active' }
  });
  if (!item) throw notFound('Product');

  let variant: Variant | null = null;
  if (input.variantId) {
    variant = await AppDataSource.getRepository(Variant).findOne({ where: { id: input.variantId as any, catalogItem: { id: item.id }, status: 'active' } });
    if (!variant) throw notFound('Variant');
  }

  // Stock check.
  if (variant) {
    const stock = await variantStockMap(identity.orgId, [String(variant.id)]);
    const available = stock.get(String(variant.id)) ?? 0;
    if (available < quantity) throw bad(`Only ${available} in stock for this option.`);
  }

  const cart = await getOrCreateCart(identity);
  const repo = AppDataSource.getRepository(StorefrontCartItem);

  // Merge with an identical existing line (same item+variant+options).
  const existing = await repo
    .createQueryBuilder('ci')
    .where('ci.cartId = :cartId', { cartId: cart.id })
    .andWhere('ci.catalogItemId = :catalogItemId', { catalogItemId: input.catalogItemId })
    .andWhere(input.variantId ? 'ci.variantId = :variantId' : 'ci.variantId IS NULL', input.variantId ? { variantId: input.variantId } : {})
    .getMany();

  const optionsJson = JSON.stringify(input.options || null);
  const match = existing.find((e) => JSON.stringify(e.options || null) === optionsJson);

  if (match) {
    const newQty = match.quantity + quantity;
    if (variant) {
      const stock = await variantStockMap(identity.orgId, [String(variant.id)]);
      const available = stock.get(String(variant.id)) ?? 0;
      if (available < newQty) throw bad(`Only ${available} in stock for this option.`);
    }
    await repo.update({ id: match.id }, { quantity: newQty });
  } else {
    await repo.save(
      repo.create({
        cartId: cart.id,
        catalogItemId: input.catalogItemId,
        variantId: input.variantId || null,
        quantity,
        options: input.options || null
      })
    );
  }

  return getCart(identity);
}

export async function updateItemQuantity(identity: CartIdentity, cartItemId: string, quantity: number) {
  const qty = Math.max(0, Math.floor(quantity));
  const cart = await AppDataSource.getRepository(StorefrontCart).findOne({ where: cartWhere(identity) });
  if (!cart) throw notFound('Cart');
  const repo = AppDataSource.getRepository(StorefrontCartItem);
  const line = await repo.findOne({ where: { id: cartItemId as any, cartId: cart.id as any } });
  if (!line) throw notFound('Cart item');

  if (qty === 0) {
    await repo.remove(line);
    return getCart(identity);
  }

  if (line.variantId) {
    const stock = await variantStockMap(identity.orgId, [String(line.variantId)]);
    const available = stock.get(String(line.variantId)) ?? 0;
    if (available < qty) throw bad(`Only ${available} in stock for this option.`);
  }
  await repo.update({ id: line.id }, { quantity: qty });
  return getCart(identity);
}

export async function removeItem(identity: CartIdentity, cartItemId: string) {
  const cart = await AppDataSource.getRepository(StorefrontCart).findOne({ where: cartWhere(identity) });
  if (!cart) throw notFound('Cart');
  const repo = AppDataSource.getRepository(StorefrontCartItem);
  const line = await repo.findOne({ where: { id: cartItemId as any, cartId: cart.id as any } });
  if (!line) throw notFound('Cart item');
  await repo.remove(line);
  return getCart(identity);
}

export async function clearCart(identity: CartIdentity) {
  const cart = await AppDataSource.getRepository(StorefrontCart).findOne({ where: cartWhere(identity) });
  if (!cart) return { id: null, items: [], count: 0, subtotal: 0 };
  await AppDataSource.getRepository(StorefrontCartItem).delete({ cartId: cart.id as any });
  return getCart(identity);
}

/** Merge a guest (session) cart into the user's cart on login. */
export async function mergeCart(orgId: string, userId: string, sessionId: string | null) {
  if (!sessionId) return;
  const guestCart = await AppDataSource.getRepository(StorefrontCart).findOne({
    where: { organizationId: orgId, sessionId }
  });
  if (!guestCart) return;

  const userCart = await getOrCreateCart({ orgId, userId });
  const repo = AppDataSource.getRepository(StorefrontCartItem);
  const guestLines = await repo.find({ where: { cartId: guestCart.id as any } });

  for (const l of guestLines) {
    await addItem(
      { orgId, userId },
      { catalogItemId: String(l.catalogItemId), variantId: l.variantId ? String(l.variantId) : null, quantity: l.quantity, options: l.options }
    ).catch(() => undefined);
  }
  await repo.delete({ cartId: guestCart.id as any });
  await AppDataSource.getRepository(StorefrontCart).delete({ id: guestCart.id });
}
