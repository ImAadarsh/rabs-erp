/** Storefront checkout: cart → ERP order (+ customer) + storefront order + Stripe/COD/bank payment. */
import type { EntityManager } from 'typeorm';
import { AppDataSource } from '@config/data-source.js';
import { StorefrontUser } from '@entities/storefront/StorefrontUser.js';
import { StorefrontOrder } from '@entities/storefront/StorefrontOrder.js';
import { StorefrontAddress } from '@entities/storefront/StorefrontAddress.js';
import { StorefrontCartItem } from '@entities/storefront/StorefrontCartItem.js';
import { Customer } from '@entities/orders/Customer.js';
import { Order } from '@entities/orders/Order.js';
import { OrderLine } from '@entities/orders/OrderLine.js';
import { OrderAddress } from '@entities/orders/OrderAddress.js';
import { CatalogItem } from '@entities/catalog/CatalogItem.js';
import { Variant } from '@entities/catalog/Variant.js';
import { getCart } from './storefrontCart.js';
import { getShippingMethods, getVatRate } from './storefrontSettings.js';
import { createPaymentIntent, retrievePaymentIntent } from './stripeService.js';
import type { StorefrontAuth } from './storefrontAuth.js';
import { bad, notFound, round2, vatPortion } from './storefrontCore.js';

interface AddressInput {
  firstName?: string;
  lastName?: string | null;
  company?: string | null;
  addressLine1?: string;
  addressLine2?: string | null;
  city?: string;
  stateProvince?: string | null;
  postalCode?: string;
  countryCode?: string;
  phone?: string | null;
  email?: string | null;
}

export interface CheckoutInput {
  paymentMethod: 'stripe' | 'cod' | 'bank_transfer';
  shippingMethod: string;
  shippingAddressId?: string | null;
  shippingAddress?: AddressInput | null;
  billingAddressId?: string | null;
  billingAddress?: AddressInput | null;
  notes?: string | null;
}

async function uniqueOrderNumber(): Promise<string> {
  for (let i = 0; i < 10; i++) {
    const d = new Date();
    const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    const n = `SF-${ymd}-${String(Math.floor(10000 + Math.random() * 90000))}`;
    const existing = await AppDataSource.getRepository(StorefrontOrder).findOne({ where: { orderNumber: n } });
    if (!existing) return n;
  }
  throw bad('Could not generate an order number, please try again.');
}

async function resolveAddress(manager: EntityManager, auth: StorefrontAuth, input: {
  id?: string | null;
  inline?: AddressInput | null;
}): Promise<Record<string, any> | null> {
  if (input.id) {
    const a = await manager.getRepository(StorefrontAddress).findOne({
      where: { id: input.id as any, organizationId: auth.orgId, userId: auth.userId as any }
    });
    if (!a) throw notFound('Address');
    return {
      firstName: a.firstName,
      lastName: a.lastName,
      company: a.company,
      addressLine1: a.addressLine1,
      addressLine2: a.addressLine2,
      city: a.city,
      stateProvince: a.stateProvince,
      postalCode: a.postalCode,
      countryCode: a.countryCode,
      phone: a.phone,
      email: a.email
    };
  }
  if (input.inline) {
    const a = input.inline;
    if (!a.firstName?.trim() || !a.addressLine1?.trim() || !a.city?.trim() || !a.postalCode?.trim()) {
      throw bad('Please provide a complete shipping address.');
    }
    return {
      firstName: a.firstName,
      lastName: a.lastName || null,
      company: a.company || null,
      addressLine1: a.addressLine1,
      addressLine2: a.addressLine2 || null,
      city: a.city,
      stateProvince: a.stateProvince || null,
      postalCode: a.postalCode,
      countryCode: (a.countryCode || 'GB').toUpperCase(),
      phone: a.phone || null,
      email: a.email || null
    };
  }
  return null;
}

async function ensureErpCustomer(manager: EntityManager, orgId: string, user: StorefrontUser): Promise<string> {
  const custRepo = manager.getRepository(Customer);
  if (user.customerId) {
    const existing = await custRepo.findOne({ where: { id: user.customerId as any } });
    if (existing) return String(existing.id);
  }
  let cust: Customer | null = null;
  if (user.email) cust = await custRepo.findOne({ where: { organization: { id: orgId }, email: user.email } });
  if (!cust && user.phone) cust = await custRepo.findOne({ where: { organization: { id: orgId }, phone: user.phone } });
  if (!cust) {
    cust = await custRepo.save(
      custRepo.create({
        organization: { id: orgId },
        email: user.email || null,
        phone: user.phone || null,
        firstName: user.firstName,
        lastName: user.lastName || null,
        customerType: 'individual'
      })
    );
  }
  return String(cust.id);
}

export async function checkout(auth: StorefrontAuth, input: CheckoutInput) {
  const orgId = auth.orgId;
  const cart = await getCart({ orgId, userId: auth.userId });
  if (!cart.items.length) throw bad('Your cart is empty.');

  const user = await AppDataSource.getRepository(StorefrontUser).findOne({ where: { id: auth.userId as any } });
  if (!user || String(user.organizationId) !== orgId) throw notFound('Account');

  const methods = await getShippingMethods(orgId);
  const method = methods.find((m) => m.code === input.shippingMethod);
  if (!method) throw bad('Unknown shipping method.');

  const vatRate = await getVatRate(orgId);

  const subtotal = cart.subtotal;
  let shipping = round2(method.price);
  if (method.freeOverAmount !== null && subtotal >= method.freeOverAmount) shipping = 0;
  const discount = 0;
  const total = round2(subtotal + shipping - discount);
  const taxAmount = vatPortion(total, vatRate);

  // Resolve addresses.
  const shippingAddress = await resolveAddress(AppDataSource.manager, auth, {
    id: input.shippingAddressId,
    inline: input.shippingAddress
  });
  if (!shippingAddress) throw bad('A shipping address is required.');
  const billingAddress = input.billingAddressId || input.billingAddress
    ? await resolveAddress(AppDataSource.manager, auth, { id: input.billingAddressId, inline: input.billingAddress })
    : null;

  // Validate stock at checkout time.
  for (const line of cart.items) {
    if (line.inStock === false) throw bad(`"${line.name}" is out of stock. Please remove it to continue.`);
  }

  const orderNumber = await uniqueOrderNumber();
  const itemsSnapshot = cart.items.map((l) => ({
    catalogItemId: l.catalogItemId,
    variantId: l.variantId,
    sku: l.sku,
    name: l.name,
    variantName: l.variantName,
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    lineTotal: l.lineTotal,
    options: l.options
  }));

  // Build ERP order within a transaction.
  const { erpOrderId, storefrontOrderId } = await AppDataSource.transaction(async (manager) => {
    const customerId = await ensureErpCustomer(manager, orgId, user);

    const order = await manager.getRepository(Order).save(
      manager.getRepository(Order).create({
        organization: { id: orgId },
        orderNumber,
        channel: 'storefront',
        customer: { id: customerId },
        customerEmail: user.email || shippingAddress.email || null,
        customerPhone: user.phone || shippingAddress.phone || null,
        orderDate: new Date(),
        currency: 'GBP',
        subtotal,
        discountAmount: discount,
        shippingAmount: shipping,
        taxAmount,
        total,
        paymentStatus: 'pending',
        fulfillmentStatus: 'pending',
        shippingMethod: method.code,
        customerNotes: input.notes || null,
        status: input.paymentMethod === 'cod' || input.paymentMethod === 'bank_transfer' ? 'pending' : 'pending'
      })
    );

    // Order lines.
    for (const l of cart.items) {
      const variant = l.variantId
        ? await manager.getRepository(Variant).findOne({ where: { id: l.variantId as any } })
        : null;
      const item = await manager.getRepository(CatalogItem).findOne({ where: { id: l.catalogItemId as any } });
      await manager.getRepository(OrderLine).save(
        manager.getRepository(OrderLine).create({
          order: { id: order.id },
          variant: variant ? { id: variant.id } : null,
          sku: l.sku,
          name: l.variantName ? `${l.name} — ${l.variantName}` : l.name,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          discountAmount: 0,
          taxRate: vatRate,
          taxAmount: vatPortion(l.lineTotal, vatRate),
          lineTotal: l.lineTotal,
          costPrice: variant?.costPrice ?? item?.costPrice ?? null,
          fulfillmentStatus: 'pending'
        })
      );
    }

    // Addresses.
    const shipAddr = manager.getRepository(OrderAddress).create({
      order: { id: order.id },
      addressType: 'shipping',
      firstName: shippingAddress.firstName,
      lastName: shippingAddress.lastName,
      company: shippingAddress.company,
      addressLine1: shippingAddress.addressLine1,
      addressLine2: shippingAddress.addressLine2,
      city: shippingAddress.city,
      stateProvince: shippingAddress.stateProvince,
      postalCode: shippingAddress.postalCode,
      countryCode: shippingAddress.countryCode,
      phone: shippingAddress.phone,
      email: shippingAddress.email
    });
    await manager.getRepository(OrderAddress).save(shipAddr);
    if (billingAddress) {
      await manager.getRepository(OrderAddress).save(
        manager.getRepository(OrderAddress).create({
          order: { id: order.id },
          addressType: 'billing',
          firstName: billingAddress.firstName,
          lastName: billingAddress.lastName,
          company: billingAddress.company,
          addressLine1: billingAddress.addressLine1,
          addressLine2: billingAddress.addressLine2,
          city: billingAddress.city,
          stateProvince: billingAddress.stateProvince,
          postalCode: billingAddress.postalCode,
          countryCode: billingAddress.countryCode,
          phone: billingAddress.phone,
          email: billingAddress.email
        })
      );
    }

    const sfOrder = await manager.getRepository(StorefrontOrder).save(
      manager.getRepository(StorefrontOrder).create({
        organizationId: orgId,
        userId: auth.userId,
        orderId: String(order.id),
        orderNumber,
        paymentMethod: input.paymentMethod,
        paymentStatus: input.paymentMethod === 'stripe' ? 'pending' : 'awaiting_payment',
        currency: 'GBP',
        subtotal,
        discountAmount: discount,
        shippingAmount: shipping,
        taxAmount,
        total,
        items: itemsSnapshot,
        shippingAddress,
        billingAddress,
        notes: input.notes || null,
        status: 'pending'
      })
    );

    // Link storefront user → ERP customer.
    if (!user.customerId) {
      await manager.getRepository(StorefrontUser).update({ id: user.id }, { customerId });
    }

    return { erpOrderId: String(order.id), storefrontOrderId: String(sfOrder.id) };
  });

  // Stripe: create payment intent after the order is persisted.
  if (input.paymentMethod === 'stripe') {
    const intent = await createPaymentIntent({
      amountMinor: Math.round(total * 100),
      currency: 'GBP',
      orderNumber,
      description: `Order ${orderNumber}`,
      customerEmail: user.email || shippingAddress.email || undefined,
      metadata: { storefrontOrderId, erpOrderId, orgId }
    });
    await AppDataSource.getRepository(StorefrontOrder).update(
      { id: storefrontOrderId as any },
      { paymentIntentId: intent.id, paymentClientSecret: intent.client_secret, paymentStatus: 'authorized' }
    );
    return {
      order: await getOrderById(auth, storefrontOrderId),
      paymentIntentId: intent.id,
      clientSecret: intent.client_secret,
      publishableKey: process.env.STRIPE_PUBLISHABLE_KEY || ''
    };
  }

  return { order: await getOrderById(auth, storefrontOrderId) };
}

async function markPaid(storefrontOrderId: string) {
  const repo = AppDataSource.getRepository(StorefrontOrder);
  const sf = await repo.findOne({ where: { id: storefrontOrderId as any } });
  if (!sf) return;
  await repo.update({ id: sf.id }, { paymentStatus: 'paid', status: 'confirmed' });
  if (sf.orderId) {
    await AppDataSource.getRepository(Order).update({ id: sf.orderId as any }, { paymentStatus: 'paid', status: 'confirmed' });
  }
}

async function markFailed(storefrontOrderId: string) {
  const repo = AppDataSource.getRepository(StorefrontOrder);
  const sf = await repo.findOne({ where: { id: storefrontOrderId as any } });
  if (!sf) return;
  await repo.update({ id: sf.id }, { paymentStatus: 'failed', status: 'pending' });
  if (sf.orderId) {
    await AppDataSource.getRepository(Order).update({ id: sf.orderId as any }, { paymentStatus: 'failed' });
  }
}

/** Poll/confirm a Stripe payment for an order (client calls after Stripe.js confirms). */
export async function confirmStripePayment(auth: StorefrontAuth, storefrontOrderId: string) {
  const sf = await AppDataSource.getRepository(StorefrontOrder).findOne({
    where: { id: storefrontOrderId as any, userId: auth.userId as any, organizationId: auth.orgId }
  });
  if (!sf) throw notFound('Order');
  if (!sf.paymentIntentId) throw bad('No payment intent for this order.');

  const intent = await retrievePaymentIntent(sf.paymentIntentId);
  if (intent.status === 'succeeded') await markPaid(storefrontOrderId);
  else if (['requires_payment_method', 'canceled', 'requires_action'].includes(intent.status)) await markFailed(storefrontOrderId);

  return getOrderById(auth, storefrontOrderId);
}

/** Stripe webhook handler (payment_intent.succeeded / payment_intent.payment_failed). */
export async function handleStripeWebhook(event: any) {
  const type = event?.type;
  const intent = event?.data?.object;
  const storefrontOrderId = intent?.metadata?.storefrontOrderId;

  if (type === 'payment_intent.succeeded') {
    if (storefrontOrderId) await markPaid(storefrontOrderId);
    else {
      // Fallback: look up by payment intent id.
      const sf = await AppDataSource.getRepository(StorefrontOrder).findOne({ where: { paymentIntentId: intent?.id } });
      if (sf) await markPaid(String(sf.id));
    }
    return { received: true };
  }

  if (type === 'payment_intent.payment_failed') {
    if (storefrontOrderId) await markFailed(storefrontOrderId);
    else {
      const sf = await AppDataSource.getRepository(StorefrontOrder).findOne({ where: { paymentIntentId: intent?.id } });
      if (sf) await markFailed(String(sf.id));
    }
    return { received: true };
  }

  return { received: true, ignored: true };
}

// ---- Order payloads (shared with storefrontOrders) ---------------------------------

function orderPayload(sf: StorefrontOrder) {
  return {
    id: String(sf.id),
    orderNumber: sf.orderNumber,
    paymentMethod: sf.paymentMethod,
    paymentStatus: sf.paymentStatus,
    status: sf.status,
    currency: sf.currency,
    subtotal: Number(sf.subtotal),
    discountAmount: Number(sf.discountAmount),
    shippingAmount: Number(sf.shippingAmount),
    taxAmount: Number(sf.taxAmount),
    total: Number(sf.total),
    items: sf.items,
    shippingAddress: sf.shippingAddress,
    billingAddress: sf.billingAddress,
    notes: sf.notes,
    createdAt: sf.createdAt,
    updatedAt: sf.updatedAt
  };
}

export async function getOrderById(auth: StorefrontAuth, id: string) {
  const sf = await AppDataSource.getRepository(StorefrontOrder).findOne({
    where: { id: id as any, organizationId: auth.orgId, userId: auth.userId as any }
  });
  if (!sf) throw notFound('Order');
  return orderPayload(sf);
}

export async function listOrders(auth: StorefrontAuth) {
  const rows = await AppDataSource.getRepository(StorefrontOrder).find({
    where: { organizationId: auth.orgId, userId: auth.userId as any },
    order: { createdAt: 'DESC' }
  });
  return rows.map(orderPayload);
}

/** Public order tracking by order number (no auth — read-only status). */
export async function trackOrder(orgId: string, orderNumber: string) {
  const sf = await AppDataSource.getRepository(StorefrontOrder).findOne({
    where: { organizationId: orgId, orderNumber }
  });
  if (!sf) throw notFound('Order');
  return {
    orderNumber: sf.orderNumber,
    status: sf.status,
    paymentStatus: sf.paymentStatus,
    paymentMethod: sf.paymentMethod,
    createdAt: sf.createdAt,
    items: sf.items.map((i: any) => ({ name: i.name, variantName: i.variantName, quantity: i.quantity }))
  };
}

// ---- Admin (staff) ---------------------------------------------------------------

export async function adminListOrders(orgId: string, filter?: { paymentStatus?: string; status?: string }) {
  const qb = AppDataSource.getRepository(StorefrontOrder)
    .createQueryBuilder('o')
    .where('o.organizationId = :orgId', { orgId });
  if (filter?.paymentStatus) qb.andWhere('o.paymentStatus = :ps', { ps: filter.paymentStatus });
  if (filter?.status) qb.andWhere('o.status = :st', { st: filter.status });
  qb.orderBy('o.createdAt', 'DESC').take(200);
  const rows = await qb.getMany();
  return rows.map((sf) => ({
    ...orderPayload(sf),
    userId: sf.userId ? String(sf.userId) : null,
    erpOrderId: sf.orderId ? String(sf.orderId) : null
  }));
}

export async function adminGetOrder(orgId: string, id: string) {
  const sf = await AppDataSource.getRepository(StorefrontOrder).findOne({ where: { id: id as any, organizationId: orgId } });
  if (!sf) throw notFound('Order');
  return { ...orderPayload(sf), userId: sf.userId ? String(sf.userId) : null, erpOrderId: sf.orderId ? String(sf.orderId) : null };
}

export async function adminUpdateOrder(orgId: string, id: string, input: {
  status?: StorefrontOrder['status'];
  paymentStatus?: StorefrontOrder['paymentStatus'];
  notes?: string | null;
}) {
  const repo = AppDataSource.getRepository(StorefrontOrder);
  const sf = await repo.findOne({ where: { id: id as any, organizationId: orgId } });
  if (!sf) throw notFound('Order');
  const patch: Partial<StorefrontOrder> = {};
  if (input.status) patch.status = input.status;
  if (input.paymentStatus) patch.paymentStatus = input.paymentStatus;
  if (input.notes !== undefined) patch.notes = input.notes || null;
  await repo.update({ id: sf.id }, patch);

  // Mirror status/paymentStatus onto the ERP order.
  if (sf.orderId && (input.status || input.paymentStatus)) {
    const erpPatch: Partial<Order> = {};
    if (input.status) {
      erpPatch.status = input.status === 'refunded' ? 'refunded' : input.status === 'cancelled' ? 'cancelled' : input.status;
    }
    if (input.paymentStatus) {
      const map: Record<StorefrontOrder['paymentStatus'], Order['paymentStatus']> = {
        pending: 'pending',
        awaiting_payment: 'pending',
        authorized: 'authorized',
        paid: 'paid',
        failed: 'failed',
        refunded: 'refunded'
      };
      erpPatch.paymentStatus = map[input.paymentStatus];
    }
    await AppDataSource.getRepository(Order).update({ id: sf.orderId as any }, erpPatch);
  }
  return adminGetOrder(orgId, id);
}
