-- ============================================================
-- Attendance Management System - migration v3
-- Adds QR attendance sessions to an EXISTING database.
--
-- Run this ONCE against the current database:
--   mysql -u root attendance_db < database/migrate_v3.sql
--
-- It only adds a new table. Students, courses, users, schedules
-- and existing attendance records are untouched.
-- Fresh installs get the same table from database/schema.sql.
-- ============================================================

USE attendance_db;

-- ------------------------------------------------------------
-- QR attendance sessions (started by a teacher)
--   - the QR token is stored only as a SHA-256 hash
--   - the token rotates every 30 seconds
--   - a session lasts 10 minutes by default
--   - scanned attendance is written to the existing
--     attendance table, so there is no duplicate data
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS qr_sessions (
  id               INT AUTO_INCREMENT PRIMARY KEY,
  lecturer_id      INT NOT NULL,
  course_id        INT NOT NULL,
  section          ENUM('Section 1', 'Section 2') NOT NULL,
  class_type       ENUM('Lecture', 'Laboratory') NOT NULL,
  date             DATE NOT NULL,
  token_hash       CHAR(64) NOT NULL,
  token_expires_at DATETIME NOT NULL,
  status           ENUM('active', 'closed') NOT NULL DEFAULT 'active',
  started_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at       DATETIME NOT NULL,
  closed_at        DATETIME NULL,
  CONSTRAINT fk_qr_lecturer FOREIGN KEY (lecturer_id)
    REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_qr_course FOREIGN KEY (course_id)
    REFERENCES courses(id) ON DELETE CASCADE,
  CONSTRAINT uq_qr_token UNIQUE (token_hash),
  INDEX idx_qr_active (status, expires_at),
  INDEX idx_qr_class (course_id, section, date, class_type)
) ENGINE=InnoDB;
