import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, Index } from 'typeorm';

/** One stop on a delivery route (an order to deliver to a customer address). */
@Entity({ name: 'delivery_stops' })
@Index('idx_delivery_stops_route', ['routeId', 'sequence'])
@Index('idx_delivery_stops_order', ['orderId'])
export class DeliveryStop {
  @PrimaryGeneratedColumn({ type: 'bigint', unsigned: true })
  id!: string;

  @Column({ name: 'organization_id', type: 'bigint', unsigned: true })
  organizationId!: string;

  @Column({ name: 'route_id', type: 'bigint', unsigned: true })
  routeId!: string;

  /** Canonical ERP orders.id. */
  @Column({ name: 'order_id', type: 'bigint', unsigned: true, nullable: true })
  orderId!: string | null;

  @Column({ name: 'storefront_order_id', type: 'bigint', unsigned: true, nullable: true })
  storefrontOrderId!: string | null;

  @Column({ type: 'int', default: 0 })
  sequence!: number;

  @Column({ type: 'enum', enum: ['pending', 'assigned', 'en_route', 'arrived', 'in_progress', 'delivered', 'failed', 'skipped', 'cancelled'], default: 'pending' })
  status!: 'pending' | 'assigned' | 'en_route' | 'arrived' | 'in_progress' | 'delivered' | 'failed' | 'skipped' | 'cancelled';

  @Column({ name: 'customer_name', type: 'varchar', length: 200, nullable: true })
  customerName!: string | null;

  @Column({ name: 'address_line1', type: 'varchar', length: 255, nullable: true })
  addressLine1!: string | null;

  @Column({ name: 'address_line2', type: 'varchar', length: 255, nullable: true })
  addressLine2!: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  city!: string | null;

  @Column({ name: 'postal_code', type: 'varchar', length: 20, nullable: true })
  postalCode!: string | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  phone!: string | null;

  @Column({ type: 'decimal', precision: 10, scale: 8, nullable: true })
  latitude!: number | null;

  @Column({ type: 'decimal', precision: 11, scale: 8, nullable: true })
  longitude!: number | null;

  @Column({ name: 'scheduled_time', type: 'datetime', nullable: true })
  scheduledTime!: Date | null;

  @Column({ name: 'arrived_at', type: 'datetime', nullable: true })
  arrivedAt!: Date | null;

  @Column({ name: 'delivered_at', type: 'datetime', nullable: true })
  deliveredAt!: Date | null;

  @Column({ name: 'signature_url', type: 'varchar', length: 500, nullable: true })
  signatureUrl!: string | null;

  @Column({ type: 'text', nullable: true })
  notes!: string | null;

  @Column({ type: 'text', nullable: true })
  reason!: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}
