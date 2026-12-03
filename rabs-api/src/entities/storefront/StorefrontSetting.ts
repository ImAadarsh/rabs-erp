import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, Index } from 'typeorm';

/** CMS key/value settings for the storefront (hero, sections, banners, legal text). */
@Entity({ name: 'storefront_settings' })
@Index('uq_storefront_settings_key', ['organizationId', 'key'], { unique: true })
export class StorefrontSetting {
  @PrimaryGeneratedColumn({ type: 'bigint', unsigned: true })
  id!: string;

  @Column({ name: 'organization_id', type: 'bigint', unsigned: true })
  organizationId!: string;

  @Column({ type: 'varchar', length: 100 })
  key!: string;

  /** String or JSON-encoded value. */
  @Column({ type: 'text' })
  value!: string;

  @Column({ name: 'group_name', type: 'varchar', length: 100, nullable: true })
  groupName!: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}
