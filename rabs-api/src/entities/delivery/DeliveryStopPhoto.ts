import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, Index } from 'typeorm';

/** Proof-of-delivery photo attached to a delivery stop. */
@Entity({ name: 'delivery_stop_photos' })
@Index('idx_delivery_stop_photos_stop', ['stopId'])
export class DeliveryStopPhoto {
  @PrimaryGeneratedColumn({ type: 'bigint', unsigned: true })
  id!: string;

  @Column({ name: 'stop_id', type: 'bigint', unsigned: true })
  stopId!: string;

  @Column({ name: 'photo_url', type: 'varchar', length: 500 })
  photoUrl!: string;

  @Column({ name: 'kind', type: 'enum', enum: ['before', 'after', 'signature'], default: 'after' })
  kind!: 'before' | 'after' | 'signature';

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;
}
