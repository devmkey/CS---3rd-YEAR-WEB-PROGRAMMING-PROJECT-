-- ============================================================
-- Attendance Management System - migration v4
-- Assigns teachers to departments.
--
-- Run this ONCE against the current database:
--   mysql -u root attendance_db < database/migrate_v4.sql
--
-- It adds a nullable department column to users (only teachers use it).
-- Existing rows are kept; set a department from Admin -> Teachers.
-- Fresh installs get the same column from database/schema.sql.
-- ============================================================

USE attendance_db;

ALTER TABLE users
  ADD COLUMN department VARCHAR(10) NULL AFTER role,
  ADD CONSTRAINT fk_users_department FOREIGN KEY (department)
    REFERENCES departments(code) ON UPDATE CASCADE ON DELETE RESTRICT;
