import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, Index } from 'typeorm';

/** Clock-in / clock-out shift for a driver (supports hours-worked reporting). */
@Entity({ name: 'driver_shifts' })
@Index('idx_driver_shifts_driver', ['organizationId', 'driverId'])
export class DriverShift {
  @PrimaryGeneratedColumn({ type: 'bigint', unsigned: true })
  id!: string;

  @Column({ name: 'organization_id', type: 'bigint', unsigned: true })
  organizationId!: string;

  @Column({ name: 'driver_id', type: 'bigint', unsigned: true })
  driverId!: string;

  @Column({ name: 'clock_in_at', type: 'datetime', nullable: true })
  clockInAt!: Date | null;

  @Column({ name: 'clock_out_at', type: 'datetime', nullable: true })
  clockOutAt!: Date | null;

  @Column({ type: 'enum', enum: ['active', 'completed'], default: 'active' })
  status!: 'active' | 'completed';

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}
