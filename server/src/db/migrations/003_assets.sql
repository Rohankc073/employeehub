-- Company equipment (laptops, phones, SIMs, ID cards) and who has it

ALTER TABLE companies
  ADD COLUMN next_asset_seq INT UNSIGNED NOT NULL DEFAULT 1 AFTER next_employee_seq;

CREATE TABLE assets (
  id              BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id      BIGINT UNSIGNED NOT NULL,
  asset_tag       VARCHAR(30)  NOT NULL,
  type            ENUM('laptop','phone','sim','id_card','other') NOT NULL,
  brand           VARCHAR(80)  NULL,            -- maker, e.g. Dell, Apple, Jio
  model           VARCHAR(120) NULL,
  serial_number   VARCHAR(80)  NULL,
  imei            VARCHAR(20)  NULL,
  imei2           VARCHAR(20)  NULL,
  sim_number      VARCHAR(20)  NULL,            -- the phone number on the SIM
  sim_provider    VARCHAR(60)  NULL,
  sim_iccid       VARCHAR(22)  NULL,
  id_card_number  VARCHAR(40)  NULL,
  specs           VARCHAR(255) NULL,            -- e.g. i5 / 16 GB / 512 GB
  purchase_date   DATE NULL,
  purchase_cost   DECIMAL(12,2) NULL,
  warranty_until  DATE NULL,
  `condition`     ENUM('new','good','fair','damaged') NOT NULL DEFAULT 'good',
  status          ENUM('available','assigned','in_repair','retired','lost') NOT NULL DEFAULT 'available',
  notes           TEXT NULL,
  created_by      BIGINT UNSIGNED NULL,
  updated_by      BIGINT UNSIGNED NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_assets_company_tag (company_id, asset_tag),
  UNIQUE KEY uq_assets_company_serial (company_id, serial_number),
  UNIQUE KEY uq_assets_company_imei (company_id, imei),
  UNIQUE KEY uq_assets_company_sim (company_id, sim_number),
  KEY ix_assets_company_type_status (company_id, type, status),
  KEY ix_assets_company_status (company_id, status),
  CONSTRAINT fk_assets_company    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_assets_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_assets_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Every hand-over and return. An asset can have at most one open assignment:
-- open_flag is 1 while not returned and NULL after, and NULLs don't clash in the unique key.
CREATE TABLE asset_assignments (
  id              BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id      BIGINT UNSIGNED NOT NULL,
  asset_id        BIGINT UNSIGNED NOT NULL,
  employee_id     BIGINT UNSIGNED NOT NULL,
  assigned_on     DATE NOT NULL,
  condition_out   ENUM('new','good','fair','damaged') NOT NULL,
  assign_notes    VARCHAR(500) NULL,
  assigned_by     BIGINT UNSIGNED NULL,
  returned_on     DATE NULL,
  condition_in    ENUM('new','good','fair','damaged') NULL,
  return_notes    VARCHAR(500) NULL,
  received_by     BIGINT UNSIGNED NULL,
  open_flag       TINYINT AS (IF(returned_on IS NULL, 1, NULL)) STORED,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_assignments_one_open (asset_id, open_flag),
  KEY ix_assignments_employee (employee_id, returned_on),
  KEY ix_assignments_company (company_id),
  CONSTRAINT fk_assignments_company  FOREIGN KEY (company_id)  REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_assignments_asset    FOREIGN KEY (asset_id)    REFERENCES assets(id)    ON DELETE CASCADE,
  CONSTRAINT fk_assignments_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
  CONSTRAINT fk_assignments_by       FOREIGN KEY (assigned_by) REFERENCES users(id)     ON DELETE SET NULL,
  CONSTRAINT fk_assignments_received FOREIGN KEY (received_by) REFERENCES users(id)     ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
