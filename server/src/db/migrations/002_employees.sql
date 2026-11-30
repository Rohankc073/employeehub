-- Employees (and candidates), their documents and salary history

ALTER TABLE companies
  ADD COLUMN next_employee_seq INT UNSIGNED NOT NULL DEFAULT 1 AFTER weekly_off_days;

CREATE TABLE departments (
  id         BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  name       VARCHAR(120) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_departments_company_name (company_id, name),
  CONSTRAINT fk_departments_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE designations (
  id         BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  name       VARCHAR(120) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_designations_company_name (company_id, name),
  CONSTRAINT fk_designations_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One row per person. A candidate becomes an employee by changing status, so
-- nothing is typed twice. Sensitive numbers are encrypted by the application;
-- only the last 4 digits are kept in clear for display and search.
CREATE TABLE employees (
  id                   BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id           BIGINT UNSIGNED NOT NULL,
  status               ENUM('candidate','active','on_notice','exited','not_joined') NOT NULL DEFAULT 'candidate',
  employee_code        VARCHAR(30)  NULL,

  first_name           VARCHAR(80)  NOT NULL,
  middle_name          VARCHAR(80)  NULL,
  last_name            VARCHAR(80)  NULL,
  full_name            VARCHAR(250) AS (TRIM(CONCAT_WS(' ', first_name, middle_name, last_name))) STORED,
  gender               ENUM('male','female','other') NULL,
  date_of_birth        DATE NULL,
  marital_status       ENUM('single','married','divorced','widowed') NULL,
  blood_group          VARCHAR(5)   NULL,

  work_email           VARCHAR(190) NULL,
  personal_email       VARCHAR(190) NULL,
  phone                VARCHAR(30)  NULL,
  alt_phone            VARCHAR(30)  NULL,
  current_address      VARCHAR(500) NULL,
  permanent_address    VARCHAR(500) NULL,

  emergency_name       VARCHAR(120) NULL,
  emergency_relation   VARCHAR(60)  NULL,
  emergency_phone      VARCHAR(30)  NULL,

  pan_number           VARCHAR(10)  NULL,
  aadhaar_enc          VARCHAR(255) NULL,
  aadhaar_last4        CHAR(4)      NULL,
  bank_name            VARCHAR(120) NULL,
  bank_account_enc     VARCHAR(255) NULL,
  bank_account_last4   CHAR(4)      NULL,
  bank_ifsc            VARCHAR(11)  NULL,
  bank_holder_name     VARCHAR(120) NULL,

  department_id        BIGINT UNSIGNED NULL,
  designation_id       BIGINT UNSIGNED NULL,
  reporting_manager_id BIGINT UNSIGNED NULL,
  employment_type      ENUM('full_time','part_time','contract','intern') NOT NULL DEFAULT 'full_time',
  work_location        VARCHAR(120) NULL,
  expected_joining_date DATE NULL,
  joining_date         DATE NULL,
  probation_end_date   DATE NULL,
  weekly_off_override  SET('MON','TUE','WED','THU','FRI','SAT','SUN') NULL,
  notes                TEXT NULL,

  created_by           BIGINT UNSIGNED NULL,
  updated_by           BIGINT UNSIGNED NULL,
  created_at           DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at           DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

  UNIQUE KEY uq_employees_company_code (company_id, employee_code),
  KEY ix_employees_company_status_name (company_id, status, full_name),
  KEY ix_employees_company_name (company_id, full_name),
  KEY ix_employees_company_phone (company_id, phone),
  KEY ix_employees_company_dept (company_id, department_id),
  KEY ix_employees_manager (reporting_manager_id),
  CONSTRAINT fk_employees_company     FOREIGN KEY (company_id)           REFERENCES companies(id)    ON DELETE CASCADE,
  CONSTRAINT fk_employees_department  FOREIGN KEY (department_id)        REFERENCES departments(id)  ON DELETE SET NULL,
  CONSTRAINT fk_employees_designation FOREIGN KEY (designation_id)       REFERENCES designations(id) ON DELETE SET NULL,
  CONSTRAINT fk_employees_manager     FOREIGN KEY (reporting_manager_id) REFERENCES employees(id)    ON DELETE SET NULL,
  CONSTRAINT fk_employees_created_by  FOREIGN KEY (created_by)           REFERENCES users(id)        ON DELETE SET NULL,
  CONSTRAINT fk_employees_updated_by  FOREIGN KEY (updated_by)           REFERENCES users(id)        ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE employee_documents (
  id           BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id   BIGINT UNSIGNED NOT NULL,
  employee_id  BIGINT UNSIGNED NOT NULL,
  category     ENUM('offer_letter','contract','id_proof','address_proof','education','experience','photo','other') NOT NULL DEFAULT 'other',
  title        VARCHAR(160) NOT NULL,
  file_name    VARCHAR(255) NOT NULL,
  storage_key  VARCHAR(255) NOT NULL,
  mime_type    VARCHAR(100) NOT NULL,
  size_bytes   INT UNSIGNED NOT NULL,
  uploaded_by  BIGINT UNSIGNED NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at   DATETIME NULL,
  KEY ix_documents_employee (employee_id, deleted_at),
  KEY ix_documents_company (company_id),
  CONSTRAINT fk_documents_company  FOREIGN KEY (company_id)  REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_documents_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
  CONSTRAINT fk_documents_user     FOREIGN KEY (uploaded_by) REFERENCES users(id)     ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Salary history: each revision is a new row; the latest effective_from <= today is current.
CREATE TABLE employee_salaries (
  id             BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id     BIGINT UNSIGNED NOT NULL,
  employee_id    BIGINT UNSIGNED NOT NULL,
  monthly_amount DECIMAL(12,2) NOT NULL,
  currency       CHAR(3) NOT NULL DEFAULT 'INR',
  effective_from DATE NOT NULL,
  note           VARCHAR(255) NULL,
  created_by     BIGINT UNSIGNED NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_salaries_employee_date (employee_id, effective_from),
  KEY ix_salaries_company (company_id),
  CONSTRAINT fk_salaries_company  FOREIGN KEY (company_id)  REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_salaries_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
  CONSTRAINT fk_salaries_user     FOREIGN KEY (created_by)  REFERENCES users(id)     ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
