-- Emirates ID, residence visa and labour card are no longer tracked.
ALTER TABLE employees
  DROP KEY ix_employees_eid_expiry,
  DROP KEY ix_employees_visa_expiry,
  DROP KEY ix_employees_labour_expiry,
  DROP COLUMN emirates_id_number,
  DROP COLUMN emirates_id_expiry,
  DROP COLUMN visa_number,
  DROP COLUMN visa_expiry,
  DROP COLUMN labour_card_number,
  DROP COLUMN labour_card_expiry;

-- Page layout taken from the uploaded letter so generated letters match it.
ALTER TABLE offer_letter_templates
  ADD COLUMN margin_mm    DECIMAL(4,1) NOT NULL DEFAULT 18.0 AFTER footer_height_mm,
  ADD COLUMN font_size_pt DECIMAL(4,1) NOT NULL DEFAULT 11.0 AFTER margin_mm;

ALTER TABLE offer_letters
  ADD COLUMN margin_mm    DECIMAL(4,1) NOT NULL DEFAULT 18.0 AFTER footer_height_mm,
  ADD COLUMN font_size_pt DECIMAL(4,1) NOT NULL DEFAULT 11.0 AFTER margin_mm;
