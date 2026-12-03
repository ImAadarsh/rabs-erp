import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, Index } from 'typeorm';

/** A line in a storefront cart, keyed to a catalog item + optional variant. */
@Entity({ name: 'storefront_cart_items' })
@Index('idx_storefront_cart_items_cart', ['cartId'])
export class StorefrontCartItem {
  @PrimaryGeneratedColumn({ type: 'bigint', unsigned: true })
  id!: string;

  @Column({ name: 'cart_id', type: 'bigint', unsigned: true })
  cartId!: string;

  @Column({ name: 'catalog_item_id', type: 'bigint', unsigned: true })
  catalogItemId!: string;

  @Column({ name: 'variant_id', type: 'bigint', unsigned: true, nullable: true })
  variantId!: string | null;

  @Column({ type: 'int' })
  quantity!: number;

  /** Chosen options snapshot e.g. { colour, size, finish, fabric }. */
  @Column({ type: 'json', nullable: true })
  options!: Record<string, any> | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}
