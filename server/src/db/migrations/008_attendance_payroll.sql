-- Attendance (HR marks each person each day), company holidays, and monthly payroll.

-- One row per person per day that HR has marked. Unmarked days have no row.
-- Weekly offs and holidays come from the company settings and are not stored here,
-- but HR may still mark someone (e.g. present on a weekly off).
CREATE TABLE attendance (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id  BIGINT UNSIGNED NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  date        DATE NOT NULL,
  status      ENUM('present','absent','half_day','paid_leave','unpaid_leave','sick_leave') NOT NULL,
  note        VARCHAR(255) NULL,
  updated_by  BIGINT UNSIGNED NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_attendance_employee_date (employee_id, date),
  KEY ix_attendance_company_date (company_id, date),
  CONSTRAINT fk_attendance_company  FOREIGN KEY (company_id)  REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_attendance_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
  CONSTRAINT fk_attendance_user     FOREIGN KEY (updated_by)  REFERENCES users(id)     ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Public holidays per company (paid, nobody needs marking).
CREATE TABLE company_holidays (
  id         BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  date       DATE NOT NULL,
  name       VARCHAR(120) NOT NULL,
  created_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_holidays_company_date (company_id, date),
  CONSTRAINT fk_holidays_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_holidays_user    FOREIGN KEY (created_by) REFERENCES users(id)     ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A finalised payroll for one company and month. Until then the month's pay is worked
-- out live from attendance and salaries; finalising freezes the figures (payroll_items)
-- and locks that month's attendance. Reopening deletes the run.
CREATE TABLE payroll_runs (
  id           BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id   BIGINT UNSIGNED NOT NULL,
  period       DATE NOT NULL,                 -- first day of the month
  created_by   BIGINT UNSIGNED NULL,
  finalized_by BIGINT UNSIGNED NULL,
  finalized_at DATETIME NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_payroll_company_period (company_id, period),
  CONSTRAINT fk_payroll_company   FOREIGN KEY (company_id)   REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_payroll_created   FOREIGN KEY (created_by)   REFERENCES users(id)     ON DELETE SET NULL,
  CONSTRAINT fk_payroll_finalized FOREIGN KEY (finalized_by) REFERENCES users(id)     ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One line per person in a payroll, with a copy of the details used, so a finalised
-- payslip never changes when the employee record does.
CREATE TABLE payroll_items (
  id                 BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  run_id             BIGINT UNSIGNED NOT NULL,
  company_id         BIGINT UNSIGNED NOT NULL,
  employee_id        BIGINT UNSIGNED NOT NULL,
  employee_code      VARCHAR(30)  NULL,
  full_name          VARCHAR(250) NOT NULL,
  designation        VARCHAR(120) NULL,
  department         VARCHAR(120) NULL,
  monthly_salary     DECIMAL(12,2) NOT NULL DEFAULT 0,
  currency           CHAR(3) NOT NULL DEFAULT 'AED',
  days_in_month      TINYINT UNSIGNED NOT NULL,
  employed_days      TINYINT UNSIGNED NOT NULL,
  present_days       DECIMAL(4,1) NOT NULL DEFAULT 0,
  paid_leave_days    DECIMAL(4,1) NOT NULL DEFAULT 0,
  sick_leave_days    DECIMAL(4,1) NOT NULL DEFAULT 0,
  absent_days        DECIMAL(4,1) NOT NULL DEFAULT 0,
  unpaid_leave_days  DECIMAL(4,1) NOT NULL DEFAULT 0,
  half_days          DECIMAL(4,1) NOT NULL DEFAULT 0,
  unmarked_days      TINYINT UNSIGNED NOT NULL DEFAULT 0,
  unpaid_days        DECIMAL(5,1) NOT NULL DEFAULT 0, -- absent + unpaid leave + half of each half day
  day_rate           DECIMAL(12,2) NOT NULL DEFAULT 0, -- monthly salary / 30
  earned_salary      DECIMAL(12,2) NOT NULL DEFAULT 0,
  additions          DECIMAL(12,2) NOT NULL DEFAULT 0,
  deductions         DECIMAL(12,2) NOT NULL DEFAULT 0,
  net_pay            DECIMAL(12,2) NOT NULL DEFAULT 0,
  UNIQUE KEY uq_payroll_items_run_employee (run_id, employee_id),
  KEY ix_payroll_items_employee (employee_id),
  CONSTRAINT fk_payroll_items_run      FOREIGN KEY (run_id)      REFERENCES payroll_runs(id) ON DELETE CASCADE,
  CONSTRAINT fk_payroll_items_company  FOREIGN KEY (company_id)  REFERENCES companies(id)    ON DELETE CASCADE,
  CONSTRAINT fk_payroll_items_employee FOREIGN KEY (employee_id) REFERENCES employees(id)    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One-off extra pay (bonus, commission…) or deductions (advance, fine…) for a person in a month.
CREATE TABLE payroll_adjustments (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id  BIGINT UNSIGNED NOT NULL,
  period      DATE NOT NULL,                  -- first day of the month
  employee_id BIGINT UNSIGNED NOT NULL,
  kind        ENUM('addition','deduction') NOT NULL,
  label       VARCHAR(120) NOT NULL,
  amount      DECIMAL(12,2) NOT NULL,
  created_by  BIGINT UNSIGNED NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_adjustments_period (company_id, period, employee_id),
  CONSTRAINT fk_adjustments_company  FOREIGN KEY (company_id)  REFERENCES companies(id)    ON DELETE CASCADE,
  CONSTRAINT fk_adjustments_employee FOREIGN KEY (employee_id) REFERENCES employees(id)    ON DELETE CASCADE,
  CONSTRAINT fk_adjustments_user     FOREIGN KEY (created_by)  REFERENCES users(id)        ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
