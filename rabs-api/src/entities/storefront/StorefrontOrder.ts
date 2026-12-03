import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, Index } from 'typeorm';

/**
 * Storefront order. Holds the customer-facing snapshot + payment details.
 * Linked to a canonical ERP `orders` row (orderId) for fulfilment / finance / inventory.
 */
@Entity({ name: 'storefront_orders' })
@Index('idx_storefront_orders_user', ['organizationId', 'userId'])
@Index('uq_storefront_orders_number', ['organizationId', 'orderNumber'], { unique: true })
@Index('idx_storefront_orders_erp', ['orderId'])
export class StorefrontOrder {
  @PrimaryGeneratedColumn({ type: 'bigint', unsigned: true })
  id!: string;

  @Column({ name: 'organization_id', type: 'bigint', unsigned: true })
  organizationId!: string;

  @Column({ name: 'user_id', type: 'bigint', unsigned: true, nullable: true })
  userId!: string | null;

  /** Canonical ERP orders.id (created during checkout). */
  @Column({ name: 'order_id', type: 'bigint', unsigned: true, nullable: true })
  orderId!: string | null;

  @Column({ name: 'order_number', type: 'varchar', length: 100 })
  orderNumber!: string;

  @Column({ name: 'payment_method', type: 'enum', enum: ['stripe', 'cod', 'bank_transfer'] })
  paymentMethod!: 'stripe' | 'cod' | 'bank_transfer';

  @Column({ name: 'payment_status', type: 'enum', enum: ['pending', 'awaiting_payment', 'authorized', 'paid', 'failed', 'refunded'], default: 'pending' })
  paymentStatus!: 'pending' | 'awaiting_payment' | 'authorized' | 'paid' | 'failed' | 'refunded';

  @Column({ name: 'payment_intent_id', type: 'varchar', length: 255, nullable: true })
  paymentIntentId!: string | null;

  @Column({ name: 'payment_client_secret', type: 'varchar', length: 255, nullable: true })
  paymentClientSecret!: string | null;

  @Column({ name: 'bank_reference', type: 'varchar', length: 255, nullable: true })
  bankReference!: string | null;

  @Column({ type: 'char', length: 3, default: 'GBP' })
  currency!: string;

  @Column({ type: 'decimal', precision: 15, scale: 2, default: 0.0 })
  subtotal!: number;

  @Column({ name: 'discount_amount', type: 'decimal', precision: 15, scale: 2, default: 0.0 })
  discountAmount!: number;

  @Column({ name: 'shipping_amount', type: 'decimal', precision: 15, scale: 2, default: 0.0 })
  shippingAmount!: number;

  @Column({ name: 'tax_amount', type: 'decimal', precision: 15, scale: 2, default: 0.0 })
  taxAmount!: number;

  @Column({ type: 'decimal', precision: 15, scale: 2 })
  total!: number;

  /** Snapshot of items at purchase: [{ variantId, sku, name, qty, unitPrice, lineTotal, options }]. */
  @Column({ type: 'json' })
  items!: Record<string, any>[];

  /** Snapshot of the shipping address. */
  @Column({ name: 'shipping_address', type: 'json' })
  shippingAddress!: Record<string, any>;

  /** Optional billing address snapshot. */
  @Column({ name: 'billing_address', type: 'json', nullable: true })
  billingAddress!: Record<string, any> | null;

  @Column({ type: 'text', nullable: true })
  notes!: string | null;

  @Column({ type: 'enum', enum: ['pending', 'confirmed', 'processing', 'completed', 'cancelled', 'refunded', 'on_hold'], default: 'pending' })
  status!: 'pending' | 'confirmed' | 'processing' | 'completed' | 'cancelled' | 'refunded' | 'on_hold';

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}
