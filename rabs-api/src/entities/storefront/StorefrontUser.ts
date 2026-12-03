import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, Index } from 'typeorm';

/**
 * A customer of the public storefront (furniture e-commerce).
 * Separate from the staff `users` table and from the ERP `customers` table,
 * but linked to an ERP `customers` row (customerId) once the first order is placed
 * so CRM / finance / fulfilment see a real customer record.
 */
@Entity({ name: 'storefront_users' })
@Index('uq_storefront_users_email', ['organizationId', 'email'], { unique: true })
@Index('uq_storefront_users_phone', ['organizationId', 'phone'], { unique: true })
export class StorefrontUser {
  @PrimaryGeneratedColumn({ type: 'bigint', unsigned: true })
  id!: string;

  @Column({ name: 'organization_id', type: 'bigint', unsigned: true })
  organizationId!: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  email!: string | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  phone!: string | null;

  @Column({ name: 'password_hash', type: 'varchar', length: 255, nullable: true })
  passwordHash!: string | null;

  @Column({ name: 'google_id', type: 'varchar', length: 255, nullable: true })
  googleId!: string | null;

  @Column({ name: 'first_name', type: 'varchar', length: 100 })
  firstName!: string;

  @Column({ name: 'last_name', type: 'varchar', length: 100, nullable: true })
  lastName!: string | null;

  @Column({ name: 'avatar_url', type: 'varchar', length: 500, nullable: true })
  avatarUrl!: string | null;

  @Column({ type: 'enum', enum: ['active', 'suspended'], default: 'active' })
  status!: 'active' | 'suspended';

  @Column({ name: 'marketing_opt_in', type: 'boolean', default: false })
  marketingOptIn!: boolean;

  /** Link to the ERP `customers` row (orders.Customer), created on first checkout. */
  @Column({ name: 'customer_id', type: 'bigint', unsigned: true, nullable: true })
  customerId!: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}
