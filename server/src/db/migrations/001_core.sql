-- Core: users, companies, HR-to-company access, audit trail

CREATE TABLE users (
  id                 BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name               VARCHAR(120)  NOT NULL,
  email              VARCHAR(190)  NOT NULL,
  phone              VARCHAR(30)   NULL,
  password_hash      VARCHAR(100)  NOT NULL,
  role               ENUM('super_admin','hr') NOT NULL,
  status             ENUM('active','disabled') NOT NULL DEFAULT 'active',
  failed_login_count INT UNSIGNED  NOT NULL DEFAULT 0,
  locked_until       DATETIME      NULL,
  last_login_at      DATETIME      NULL,
  password_changed_at DATETIME     NULL,
  created_by         BIGINT UNSIGNED NULL,
  created_at         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_users_email (email),
  KEY ix_users_role_status (role, status),
  CONSTRAINT fk_users_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE companies (
  id              BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name            VARCHAR(160) NOT NULL,
  code            VARCHAR(12)  NOT NULL,
  color           CHAR(7)      NOT NULL DEFAULT '#0F6E66',
  address_line1   VARCHAR(200) NULL,
  address_line2   VARCHAR(200) NULL,
  city            VARCHAR(100) NULL,
  state           VARCHAR(100) NULL,
  postal_code     VARCHAR(20)  NULL,
  country         VARCHAR(100) NULL DEFAULT 'India',
  contact_email   VARCHAR(190) NULL,
  contact_phone   VARCHAR(30)  NULL,
  weekly_off_days SET('MON','TUE','WED','THU','FRI','SAT','SUN') NOT NULL DEFAULT 'SUN',
  status          ENUM('active','archived') NOT NULL DEFAULT 'active',
  created_by      BIGINT UNSIGNED NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_companies_code (code),
  KEY ix_companies_status_name (status, name),
  CONSTRAINT fk_companies_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Which companies an HR user can work in (many-to-many)
CREATE TABLE user_companies (
  user_id    BIGINT UNSIGNED NOT NULL,
  company_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, company_id),
  KEY ix_user_companies_company (company_id),
  CONSTRAINT fk_uc_user    FOREIGN KEY (user_id)    REFERENCES users(id)     ON DELETE CASCADE,
  CONSTRAINT fk_uc_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE audit_logs (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  actor_id    BIGINT UNSIGNED NULL,
  company_id  BIGINT UNSIGNED NULL,
  action      VARCHAR(60)  NOT NULL,
  entity_type VARCHAR(60)  NOT NULL,
  entity_id   BIGINT UNSIGNED NULL,
  summary     VARCHAR(255) NULL,
  changes     JSON         NULL,
  ip          VARCHAR(64)  NULL,
  user_agent  VARCHAR(255) NULL,
  request_id  VARCHAR(64)  NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_audit_company_time (company_id, created_at),
  KEY ix_audit_entity (entity_type, entity_id),
  KEY ix_audit_actor_time (actor_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
