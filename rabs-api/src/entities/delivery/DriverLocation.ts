import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, Index } from 'typeorm';

/** Live GPS ping streamed from the driver app to the ERP. */
@Entity({ name: 'driver_locations' })
@Index('idx_driver_locations_driver_time', ['driverId', 'recordedAt'])
export class DriverLocation {
  @PrimaryGeneratedColumn({ type: 'bigint', unsigned: true })
  id!: string;

  @Column({ name: 'driver_id', type: 'bigint', unsigned: true })
  driverId!: string;

  @Column({ type: 'decimal', precision: 10, scale: 8 })
  latitude!: number;

  @Column({ type: 'decimal', precision: 11, scale: 8 })
  longitude!: number;

  @Column({ type: 'decimal', precision: 8, scale: 3, nullable: true })
  bearing!: number | null;

  @Column({ type: 'decimal', precision: 8, scale: 2, nullable: true })
  speed!: number | null;

  @Column({ type: 'decimal', precision: 8, scale: 2, nullable: true })
  accuracy!: number | null;

  @Column({ name: 'recorded_at', type: 'datetime' })
  recordedAt!: Date;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;
}
