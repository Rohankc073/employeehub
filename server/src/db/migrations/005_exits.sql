-- No bank details are kept.
ALTER TABLE employees
  DROP COLUMN bank_name,
  DROP COLUMN bank_holder_name,
  DROP COLUMN iban_enc,
  DROP COLUMN iban_last4,
  ADD COLUMN last_working_day DATE NULL AFTER probation_end_date;

-- An employee leaving. At most one open (in progress) exit per employee.
CREATE TABLE employee_exits (
  id                BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id        BIGINT UNSIGNED NOT NULL,
  employee_id       BIGINT UNSIGNED NOT NULL,
  status            ENUM('in_progress','completed','cancelled') NOT NULL DEFAULT 'in_progress',
  exit_type         ENUM('resignation','termination','end_of_contract','absconding','retirement','death','other') NOT NULL,
  notice_date       DATE NOT NULL,            -- resignation submitted / notice given
  last_working_day  DATE NOT NULL,
  reason            VARCHAR(1000) NULL,
  initiated_by      BIGINT UNSIGNED NULL,
  completed_by      BIGINT UNSIGNED NULL,
  completed_at      DATETIME NULL,
  cancelled_by      BIGINT UNSIGNED NULL,
  cancelled_at      DATETIME NULL,
  cancel_reason     VARCHAR(500) NULL,
  open_flag         TINYINT AS (IF(status = 'in_progress', 1, NULL)) STORED,
  created_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_exits_one_open (employee_id, open_flag),
  KEY ix_exits_company_status (company_id, status, last_working_day),
  CONSTRAINT fk_exits_company   FOREIGN KEY (company_id)   REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_exits_employee  FOREIGN KEY (employee_id)  REFERENCES employees(id) ON DELETE CASCADE,
  CONSTRAINT fk_exits_initiated FOREIGN KEY (initiated_by) REFERENCES users(id)     ON DELETE SET NULL,
  CONSTRAINT fk_exits_completed FOREIGN KEY (completed_by) REFERENCES users(id)     ON DELETE SET NULL,
  CONSTRAINT fk_exits_cancelled FOREIGN KEY (cancelled_by) REFERENCES users(id)     ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Checklist lines. Asset lines are done when that hand-over is closed (taken back
-- or marked not returned); custom lines are ticked by HR.
CREATE TABLE exit_checklist_items (
  id                  BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  exit_id             BIGINT UNSIGNED NOT NULL,
  company_id          BIGINT UNSIGNED NOT NULL,
  kind                ENUM('asset','custom') NOT NULL,
  asset_assignment_id BIGINT UNSIGNED NULL,
  title               VARCHAR(200) NOT NULL,
  is_done             TINYINT(1) NOT NULL DEFAULT 0,
  remarks             VARCHAR(500) NULL,
  done_by             BIGINT UNSIGNED NULL,
  done_at             DATETIME NULL,
  sort_order          INT NOT NULL DEFAULT 0,
  created_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_items_assignment (exit_id, asset_assignment_id),
  KEY ix_items_exit (exit_id, sort_order),
  CONSTRAINT fk_items_exit       FOREIGN KEY (exit_id)             REFERENCES employee_exits(id)    ON DELETE CASCADE,
  CONSTRAINT fk_items_company    FOREIGN KEY (company_id)          REFERENCES companies(id)         ON DELETE CASCADE,
  CONSTRAINT fk_items_assignment FOREIGN KEY (asset_assignment_id) REFERENCES asset_assignments(id) ON DELETE CASCADE,
  CONSTRAINT fk_items_done_by    FOREIGN KEY (done_by)             REFERENCES users(id)             ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
