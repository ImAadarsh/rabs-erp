-- RABS V2 features: units, room categories, media policy, appointment slots & visit stages,
-- booking timing/availability, dynamic 50% deposit, reminders, shipping, print defaults, letterhead, distinct status colours.
-- MySQL 8.4 compatible, one statement per change, idempotent via runMigration022.ts.

ALTER TABLE rabs_settings MODIFY COLUMN deposit_percent DECIMAL(6,2) NOT NULL DEFAULT 50.00;
UPDATE rabs_settings SET deposit_percent = 50.00 WHERE deposit_mode = 'percent' AND deposit_percent = 25.00;

ALTER TABLE rabs_settings ADD COLUMN default_area_unit ENUM('m2','sqyd') NOT NULL DEFAULT 'm2' AFTER quote_validity_days;
ALTER TABLE rabs_settings ADD COLUMN media_policy JSON NULL AFTER role_permissions;
ALTER TABLE rabs_settings ADD COLUMN appointment_slots JSON NULL AFTER media_policy;
ALTER TABLE rabs_settings ADD COLUMN reminder_settings JSON NULL AFTER appointment_slots;
ALTER TABLE rabs_settings ADD COLUMN print_defaults JSON NULL AFTER reminder_settings;
ALTER TABLE rabs_settings ADD COLUMN letterhead JSON NULL AFTER print_defaults;
ALTER TABLE rabs_settings ADD COLUMN shipping_options JSON NULL AFTER letterhead;

CREATE TABLE IF NOT EXISTS rabs_room_categories (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  organization_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(80) NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_rabs_room_cat (organization_id, name),
  KEY idx_rabs_room_cat_org (organization_id, is_active, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE rabs_rooms ADD COLUMN room_category_id BIGINT UNSIGNED NULL AFTER job_id;
ALTER TABLE rabs_rooms ADD COLUMN category_name VARCHAR(80) NULL AFTER room_category_id;
ALTER TABLE rabs_rooms ADD COLUMN area_unit ENUM('m2','sqyd') NOT NULL DEFAULT 'm2' AFTER unit_input;
ALTER TABLE rabs_rooms ADD COLUMN original_area DECIMAL(10,2) NULL AFTER area_sqyd;

ALTER TABLE rabs_jobs ADD COLUMN area_unit ENUM('m2','sqyd') NULL AFTER title;
ALTER TABLE rabs_jobs ADD COLUMN deposit_mode ENUM('percent','fixed','none') NULL AFTER deposit_required;
ALTER TABLE rabs_jobs ADD COLUMN deposit_percent DECIMAL(6,2) NULL AFTER deposit_mode;
ALTER TABLE rabs_jobs ADD COLUMN deposit_fixed_amount DECIMAL(12,2) NULL AFTER deposit_percent;
ALTER TABLE rabs_jobs ADD COLUMN preferred_day DATE NULL AFTER notes;
ALTER TABLE rabs_jobs ADD COLUMN preferred_slot VARCHAR(60) NULL AFTER preferred_day;
ALTER TABLE rabs_jobs ADD COLUMN customer_availability VARCHAR(120) NULL AFTER preferred_slot;
ALTER TABLE rabs_jobs ADD COLUMN estimated_fitting_hours DECIMAL(5,2) NULL AFTER customer_availability;
ALTER TABLE rabs_jobs ADD COLUMN dispatched_at DATETIME NULL AFTER estimated_fitting_hours;
ALTER TABLE rabs_jobs ADD COLUMN arrived_at DATETIME NULL AFTER dispatched_at;
ALTER TABLE rabs_jobs ADD COLUMN measured_at DATETIME NULL AFTER arrived_at;
ALTER TABLE rabs_jobs ADD COLUMN work_started_at DATETIME NULL AFTER measured_at;
ALTER TABLE rabs_jobs ADD COLUMN payment_due_date DATE NULL AFTER balance_due;
ALTER TABLE rabs_jobs ADD COLUMN shipping_method VARCHAR(80) NULL AFTER requires_delivery;
ALTER TABLE rabs_jobs ADD COLUMN shipping_address VARCHAR(500) NULL AFTER shipping_method;
ALTER TABLE rabs_jobs ADD COLUMN shipping_cost DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER shipping_address;
ALTER TABLE rabs_jobs ADD COLUMN shipping_carrier VARCHAR(80) NULL AFTER shipping_cost;
ALTER TABLE rabs_jobs ADD COLUMN shipping_tracking_number VARCHAR(120) NULL AFTER shipping_carrier;
ALTER TABLE rabs_jobs ADD COLUMN shipping_status ENUM('not_required','pending','packed','dispatched','in_transit','out_for_delivery','delivered','failed') NOT NULL DEFAULT 'not_required' AFTER shipping_tracking_number;
ALTER TABLE rabs_jobs ADD COLUMN shipped_at DATETIME NULL AFTER shipping_status;
ALTER TABLE rabs_jobs ADD COLUMN delivered_at DATETIME NULL AFTER shipped_at;
ALTER TABLE rabs_jobs ADD COLUMN shipping_notes TEXT NULL AFTER delivered_at;

ALTER TABLE rabs_appointments ADD COLUMN preferred_day DATE NULL AFTER scheduled_at;
ALTER TABLE rabs_appointments ADD COLUMN preferred_slot VARCHAR(60) NULL AFTER preferred_day;
ALTER TABLE rabs_appointments ADD COLUMN slot VARCHAR(60) NULL AFTER preferred_slot;
ALTER TABLE rabs_appointments ADD COLUMN visit_stage ENUM('scheduled','dispatched','arrived','measured','work_in_progress','completed','cancelled') NOT NULL DEFAULT 'scheduled' AFTER status;
ALTER TABLE rabs_appointments ADD COLUMN dispatched_at DATETIME NULL AFTER visit_stage;
ALTER TABLE rabs_appointments ADD COLUMN arrived_at DATETIME NULL AFTER dispatched_at;
ALTER TABLE rabs_appointments ADD COLUMN measured_at DATETIME NULL AFTER arrived_at;
ALTER TABLE rabs_appointments ADD COLUMN work_started_at DATETIME NULL AFTER measured_at;
ALTER TABLE rabs_appointments ADD COLUMN completed_at DATETIME NULL AFTER work_started_at;
ALTER TABLE rabs_appointments ADD COLUMN requested_by_customer TINYINT(1) NOT NULL DEFAULT 0 AFTER completed_at;
ALTER TABLE rabs_appointments ADD COLUMN customer_notes TEXT NULL AFTER requested_by_customer;

ALTER TABLE rabs_bookings ADD COLUMN start_time VARCHAR(10) NULL AFTER slot;
ALTER TABLE rabs_bookings ADD COLUMN end_time VARCHAR(10) NULL AFTER start_time;
ALTER TABLE rabs_bookings ADD COLUMN estimated_duration_hours DECIMAL(5,2) NOT NULL DEFAULT 3.00 AFTER end_time;
ALTER TABLE rabs_bookings ADD COLUMN customer_availability VARCHAR(120) NULL AFTER estimated_duration_hours;

ALTER TABLE rabs_quotes ADD COLUMN deposit_mode ENUM('percent','fixed','none') NULL AFTER deposit_required;
ALTER TABLE rabs_quotes ADD COLUMN deposit_percent DECIMAL(6,2) NULL AFTER deposit_mode;
ALTER TABLE rabs_quotes ADD COLUMN deposit_fixed_amount DECIMAL(12,2) NULL AFTER deposit_percent;

ALTER TABLE rabs_invoices ADD COLUMN due_date DATE NULL AFTER issued_at;

ALTER TABLE rabs_payment_reminders MODIFY COLUMN channel ENUM('email','sms','whatsapp','call','note') NOT NULL DEFAULT 'note';

CREATE TABLE IF NOT EXISTS rabs_reminder_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  organization_id BIGINT UNSIGNED NOT NULL,
  job_id BIGINT UNSIGNED NOT NULL,
  entity_type ENUM('appointment','booking','payment') NOT NULL,
  entity_id BIGINT UNSIGNED NOT NULL,
  lead_key VARCHAR(40) NOT NULL,
  recipient_role ENUM('admin','assignee','customer') NOT NULL,
  recipient_id VARCHAR(100) NOT NULL,
  channel ENUM('email','whatsapp','sms') NOT NULL,
  target_address VARCHAR(190) NULL,
  scheduled_for DATETIME NULL,
  status ENUM('sent','skipped','failed') NOT NULL DEFAULT 'sent',
  reason VARCHAR(255) NULL,
  sent_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_rabs_rem_dedupe (organization_id, entity_type, entity_id, lead_key, recipient_role, recipient_id, channel),
  KEY idx_rabs_remlog_org (organization_id, sent_at),
  KEY idx_rabs_remlog_job (job_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

UPDATE rabs_statuses SET color = '#4B5563', text_color = '#FFFFFF' WHERE code = 'NEW';
UPDATE rabs_statuses SET color = '#2563EB', text_color = '#FFFFFF' WHERE code = 'APPOINTMENT';
UPDATE rabs_statuses SET color = '#7C3AED', text_color = '#FFFFFF' WHERE code = 'MEASUREMENT';
UPDATE rabs_statuses SET color = '#CBD5E1', text_color = '#111827' WHERE code = 'QUOTE_DRAFT';
UPDATE rabs_statuses SET color = '#F59E0B', text_color = '#111827' WHERE code = 'QUOTE_SENT';
UPDATE rabs_statuses SET color = '#15803D', text_color = '#FFFFFF' WHERE code = 'ACCEPTED';
UPDATE rabs_statuses SET color = '#C2410C', text_color = '#FFFFFF' WHERE code = 'DEPOSIT_PENDING';
UPDATE rabs_statuses SET color = '#0F766E', text_color = '#FFFFFF' WHERE code = 'CONFIRMED';
UPDATE rabs_statuses SET color = '#BE123C', text_color = '#FFFFFF' WHERE code = 'MATERIALS_PENDING';
UPDATE rabs_statuses SET color = '#0E7490', text_color = '#FFFFFF' WHERE code = 'READY_TO_FIT';
UPDATE rabs_statuses SET color = '#0369A1', text_color = '#FFFFFF' WHERE code = 'DELIVERY_REQUIRED';
UPDATE rabs_statuses SET color = '#4338CA', text_color = '#FFFFFF' WHERE code = 'FITTING_BOOKED';
UPDATE rabs_statuses SET color = '#FACC15', text_color = '#111827' WHERE code = 'FITTING_TODAY';
UPDATE rabs_statuses SET color = '#047857', text_color = '#FFFFFF' WHERE code = 'FITTING_COMPLETE';
UPDATE rabs_statuses SET color = '#6D28D9', text_color = '#FFFFFF' WHERE code = 'DELIVERY_BOOKED';
UPDATE rabs_statuses SET color = '#4D7C0F', text_color = '#FFFFFF' WHERE code = 'DELIVERY_COMPLETE';
UPDATE rabs_statuses SET color = '#B45309', text_color = '#FFFFFF' WHERE code = 'BALANCE_PENDING';
UPDATE rabs_statuses SET color = '#14532D', text_color = '#FFFFFF' WHERE code = 'FULLY_PAID';
UPDATE rabs_statuses SET color = '#B91C1C', text_color = '#FFFFFF' WHERE code = 'ISSUE';
UPDATE rabs_statuses SET color = '#111827', text_color = '#FFFFFF' WHERE code = 'CLOSED';
