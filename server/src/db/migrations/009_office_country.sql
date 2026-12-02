-- A company's country is now picked from the office countries the app supports
-- (it used to be free text). Tidy existing values to those names.
UPDATE companies SET country = 'United Arab Emirates'
  WHERE LOWER(TRIM(country)) IN ('united arab emirates', 'uae', 'ae', 'u.a.e', 'emirates', 'dubai', 'abu dhabi', 'sharjah');
UPDATE companies SET country = 'India' WHERE LOWER(TRIM(country)) IN ('india', 'in', 'bharat');
UPDATE companies SET country = 'Nepal' WHERE LOWER(TRIM(country)) IN ('nepal', 'np');
UPDATE companies SET country = 'United States'
  WHERE LOWER(TRIM(country)) IN ('united states', 'us', 'usa', 'u.s.', 'u.s.a.', 'united states of america', 'america');
UPDATE companies SET country = 'United Arab Emirates' WHERE country IS NULL OR TRIM(country) = '';

ALTER TABLE companies MODIFY country VARCHAR(100) NOT NULL DEFAULT 'United Arab Emirates';
