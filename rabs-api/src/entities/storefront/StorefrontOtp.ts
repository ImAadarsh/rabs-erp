import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, Index } from 'typeorm';

/**
 * One-time passcode for storefront login / registration / password reset.
 * Persisted (unlike the in-memory RABS portal OTP) so codes survive restarts.
 */
@Entity({ name: 'storefront_otps' })
@Index('idx_storefront_otps_ident', ['organizationId', 'identifier', 'purpose'])
export class StorefrontOtp {
  @PrimaryGeneratedColumn({ type: 'bigint', unsigned: true })
  id!: string;

  @Column({ name: 'organization_id', type: 'bigint', unsigned: true })
  organizationId!: string;

  /** Normalized email (e:user@x.com) or phone (p:+44…). */
  @Column({ type: 'varchar', length: 255 })
  identifier!: string;

  @Column({ type: 'varchar', length: 12 })
  code!: string;

  @Column({ type: 'enum', enum: ['login', 'register', 'password_reset'] })
  purpose!: 'login' | 'register' | 'password_reset';

  @Column({ name: 'expires_at', type: 'datetime' })
  expiresAt!: Date;

  @Column({ type: 'int', default: 0 })
  attempts!: number;

  @Column({ type: 'boolean', default: false })
  consumed!: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;
}
