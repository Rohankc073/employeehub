-- Reminders are worked out live, so "read" is remembered separately: one row per person
-- per reminder they marked as read (reminder ids are like "payroll-3-2026-11").
CREATE TABLE notification_reads (
  user_id         BIGINT UNSIGNED NOT NULL,
  notification_id VARCHAR(120) NOT NULL,
  read_at         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, notification_id),
  CONSTRAINT fk_notification_reads_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
