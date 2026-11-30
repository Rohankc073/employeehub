-- Offer letter templates (one per position) and the letters made from them.

CREATE TABLE offer_letter_templates (
  id                BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id        BIGINT UNSIGNED NOT NULL,
  name              VARCHAR(160) NOT NULL,
  description       VARCHAR(255) NULL,
  -- Letter body as sanitised HTML. Fields appear as <span data-field="key">.
  body_html         MEDIUMTEXT NOT NULL,
  -- [{ key, label, type: text|date|money|number, source: employee field or "manual" }]
  fields            JSON NOT NULL,
  header_image_key  VARCHAR(255) NULL,
  footer_image_key  VARCHAR(255) NULL,
  header_height_mm  SMALLINT UNSIGNED NOT NULL DEFAULT 35,
  footer_height_mm  SMALLINT UNSIGNED NOT NULL DEFAULT 20,
  source_file_name  VARCHAR(255) NULL,
  source_kind       ENUM('docx','pdf','blank') NOT NULL DEFAULT 'blank',
  detected_by       ENUM('ai','rules','none') NOT NULL DEFAULT 'none',
  status            ENUM('active','archived') NOT NULL DEFAULT 'active',
  created_by        BIGINT UNSIGNED NULL,
  updated_by        BIGINT UNSIGNED NULL,
  created_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY ix_templates_company_status (company_id, status, name),
  CONSTRAINT fk_templates_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_templates_created FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_templates_updated FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE offer_letters (
  id                BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id        BIGINT UNSIGNED NOT NULL,
  employee_id       BIGINT UNSIGNED NOT NULL,
  template_id       BIGINT UNSIGNED NULL,
  title             VARCHAR(200) NOT NULL,
  -- Snapshot of the template when the letter was started, so later template edits don't change it.
  body_html         MEDIUMTEXT NOT NULL,
  fields            JSON NOT NULL,
  `values`          JSON NOT NULL,
  -- Set when HR edits the whole letter by hand; then it is used as-is instead of body + values.
  custom_html       MEDIUMTEXT NULL,
  header_image_key  VARCHAR(255) NULL,
  footer_image_key  VARCHAR(255) NULL,
  header_height_mm  SMALLINT UNSIGNED NOT NULL DEFAULT 35,
  footer_height_mm  SMALLINT UNSIGNED NOT NULL DEFAULT 20,
  status            ENUM('draft','issued') NOT NULL DEFAULT 'draft',
  document_id       BIGINT UNSIGNED NULL,
  issued_at         DATETIME NULL,
  issued_by         BIGINT UNSIGNED NULL,
  created_by        BIGINT UNSIGNED NULL,
  updated_by        BIGINT UNSIGNED NULL,
  created_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY ix_letters_company_status (company_id, status, created_at),
  KEY ix_letters_employee (employee_id),
  CONSTRAINT fk_letters_company  FOREIGN KEY (company_id)  REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_letters_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
  CONSTRAINT fk_letters_template FOREIGN KEY (template_id) REFERENCES offer_letter_templates(id) ON DELETE SET NULL,
  CONSTRAINT fk_letters_document FOREIGN KEY (document_id) REFERENCES employee_documents(id) ON DELETE SET NULL,
  CONSTRAINT fk_letters_issued   FOREIGN KEY (issued_by)   REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_letters_created  FOREIGN KEY (created_by)  REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_letters_updated  FOREIGN KEY (updated_by)  REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
