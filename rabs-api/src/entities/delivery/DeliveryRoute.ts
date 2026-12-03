import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, Index } from 'typeorm';

/** A driver's daily delivery route (ordered set of stops). */
@Entity({ name: 'delivery_routes' })
@Index('idx_delivery_routes_driver', ['organizationId', 'driverId', 'routeDate'])
export class DeliveryRoute {
  @PrimaryGeneratedColumn({ type: 'bigint', unsigned: true })
  id!: string;

  @Column({ name: 'organization_id', type: 'bigint', unsigned: true })
  organizationId!: string;

  @Column({ name: 'driver_id', type: 'bigint', unsigned: true })
  driverId!: string;

  @Column({ name: 'route_date', type: 'date' })
  routeDate!: string;

  @Column({ type: 'varchar', length: 200, nullable: true })
  name!: string | null;

  @Column({ type: 'enum', enum: ['planned', 'in_progress', 'completed', 'cancelled'], default: 'planned' })
  status!: 'planned' | 'in_progress' | 'completed' | 'cancelled';

  @Column({ name: 'started_at', type: 'datetime', nullable: true })
  startedAt!: Date | null;

  @Column({ name: 'completed_at', type: 'datetime', nullable: true })
  completedAt!: Date | null;

  @Column({ type: 'text', nullable: true })
  notes!: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}
