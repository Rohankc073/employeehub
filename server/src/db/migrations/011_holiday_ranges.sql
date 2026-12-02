-- A holiday can now run over several days (e.g. Dashain, 15 days). Each day keeps its own
-- row, so attendance and payroll read holidays exactly as before; the days of one holiday
-- share a group_id (the id of its first day) so they are listed and removed together.
ALTER TABLE company_holidays
  ADD COLUMN group_id BIGINT UNSIGNED NULL AFTER name,
  ADD KEY idx_holidays_group (company_id, group_id);
