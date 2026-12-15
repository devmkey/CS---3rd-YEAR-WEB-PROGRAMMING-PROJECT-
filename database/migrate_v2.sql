-- ============================================================
-- Attendance Management System - migration v2
-- Adds departments, schedules, student accounts and course
-- departments to an EXISTING database.
--
-- Run this ONCE against the old database:
--   mysql -u root attendance_db < database/migrate_v2.sql
--
-- It keeps all existing students, courses, users and attendance.
-- Fresh installs should use database/schema.sql instead.
-- ============================================================

USE attendance_db;

-- ------------------------------------------------------------
-- Departments
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS departments (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  code       VARCHAR(10)  NOT NULL UNIQUE,
  name       VARCHAR(100) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

INSERT IGNORE INTO departments (code, name) VALUES
  ('IS', 'Information Systems'),
  ('IT', 'Information Technology'),
  ('CS', 'Computer Science');

-- students.department: ENUM -> department code with a foreign key
ALTER TABLE students MODIFY department VARCHAR(10) NOT NULL;

ALTER TABLE students
  ADD CONSTRAINT fk_students_department FOREIGN KEY (department)
  REFERENCES departments(code) ON UPDATE CASCADE ON DELETE RESTRICT;

-- courses belong to a department
ALTER TABLE courses
  ADD COLUMN department_id INT NULL AFTER course_name,
  ADD CONSTRAINT fk_courses_department FOREIGN KEY (department_id)
  REFERENCES departments(id) ON DELETE SET NULL;

-- ------------------------------------------------------------
-- Student login accounts
-- ------------------------------------------------------------
ALTER TABLE users MODIFY role ENUM('admin', 'lecturer', 'student') NOT NULL;

ALTER TABLE users
  ADD COLUMN student_id INT NULL UNIQUE AFTER role,
  ADD CONSTRAINT fk_users_student FOREIGN KEY (student_id)
  REFERENCES students(id) ON DELETE CASCADE;

-- ------------------------------------------------------------
-- Weekly schedules
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS schedules (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  lecturer_id INT NOT NULL,
  course_id   INT NOT NULL,
  section     ENUM('Section 1', 'Section 2') NOT NULL,
  class_type  ENUM('Lecture', 'Laboratory') NOT NULL,
  day_of_week ENUM('Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday') NOT NULL,
  start_time  TIME NOT NULL,
  end_time    TIME NOT NULL,
  room        VARCHAR(50) DEFAULT NULL,
  created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_schedules_lecturer FOREIGN KEY (lecturer_id)
    REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_schedules_course FOREIGN KEY (course_id)
    REFERENCES courses(id) ON DELETE CASCADE,
  INDEX idx_schedules_lecturer_day (lecturer_id, day_of_week, start_time)
) ENGINE=InnoDB;
