-- UAE setup: nationality-based IDs, UAE documents with expiry dates, one salary
-- figure in AED, and assets recorded only as things given to employees.

-- Employees ------------------------------------------------------------------
ALTER TABLE employees
  ADD COLUMN nationality        CHAR(2)      NULL AFTER marital_status,
  CHANGE COLUMN aadhaar_enc      national_id_enc   VARCHAR(255) NULL,
  CHANGE COLUMN aadhaar_last4    national_id_last4 CHAR(4)      NULL,
  CHANGE COLUMN bank_account_enc iban_enc          VARCHAR(255) NULL,
  CHANGE COLUMN bank_account_last4 iban_last4      CHAR(4)      NULL,
  ADD COLUMN passport_number    VARCHAR(20)  NULL AFTER national_id_last4,
  ADD COLUMN passport_expiry    DATE         NULL AFTER passport_number,
  ADD COLUMN emirates_id_number CHAR(15)     NULL AFTER passport_expiry,
  ADD COLUMN emirates_id_expiry DATE         NULL AFTER emirates_id_number,
  ADD COLUMN visa_number        VARCHAR(30)  NULL AFTER emirates_id_expiry,
  ADD COLUMN visa_expiry        DATE         NULL AFTER visa_number,
  ADD COLUMN labour_card_number VARCHAR(30)  NULL AFTER visa_expiry,
  ADD COLUMN labour_card_expiry DATE         NULL AFTER labour_card_number,
  ADD COLUMN monthly_salary     DECIMAL(12,2) NULL AFTER probation_end_date,
  ADD COLUMN salary_currency    CHAR(3)      NOT NULL DEFAULT 'AED' AFTER monthly_salary,
  DROP COLUMN blood_group,
  DROP COLUMN pan_number,
  DROP COLUMN bank_ifsc,
  ADD KEY ix_employees_passport_expiry (company_id, passport_expiry),
  ADD KEY ix_employees_eid_expiry (company_id, emirates_id_expiry),
  ADD KEY ix_employees_visa_expiry (company_id, visa_expiry),
  ADD KEY ix_employees_labour_expiry (company_id, labour_card_expiry);

-- Keep the latest salary figure, then drop the history table.
UPDATE employees e
JOIN (
  SELECT s.employee_id, s.monthly_amount
  FROM employee_salaries s
  JOIN (SELECT employee_id, MAX(effective_from) AS d FROM employee_salaries GROUP BY employee_id) latest
    ON latest.employee_id = s.employee_id AND latest.d = s.effective_from
) cur ON cur.employee_id = e.id
SET e.monthly_salary = cur.monthly_amount;

DROP TABLE employee_salaries;

-- Documents ------------------------------------------------------------------
ALTER TABLE employee_documents
  MODIFY COLUMN category ENUM(
    'offer_letter','contract','id_proof','address_proof','education','experience','photo','other',
    'passport','national_id','emirates_id','visa','labour_card','family_book'
  ) NOT NULL DEFAULT 'other';
UPDATE employee_documents SET category = 'national_id' WHERE category = 'id_proof';
UPDATE employee_documents SET category = 'other' WHERE category = 'address_proof';
ALTER TABLE employee_documents
  MODIFY COLUMN category ENUM(
    'offer_letter','contract','passport','national_id','emirates_id','visa','labour_card','family_book',
    'education','experience','photo','other'
  ) NOT NULL DEFAULT 'other';

-- Assets: only "with an employee", "returned" or "lost" ------------------------
ALTER TABLE assets
  MODIFY COLUMN status ENUM('available','assigned','in_repair','retired','lost','returned') NOT NULL DEFAULT 'assigned';
UPDATE assets SET status = 'returned' WHERE status IN ('available','in_repair','retired');
ALTER TABLE assets
  MODIFY COLUMN status ENUM('assigned','returned','lost') NOT NULL DEFAULT 'assigned';

-- Companies default to the UAE.
ALTER TABLE companies MODIFY COLUMN country VARCHAR(100) NULL DEFAULT 'United Arab Emirates';
