-- ============================================================
-- Attendance Management System
-- Arsi University - Computer Science Department
-- Step 1: Database (MySQL)
-- ============================================================

CREATE DATABASE IF NOT EXISTS attendance_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE attendance_db;

-- ------------------------------------------------------------
-- 1. users  (admin + lecturer accounts)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  username      VARCHAR(50)  NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,          -- bcrypt hash, never plain text
  full_name     VARCHAR(100) NOT NULL,
  role          ENUM('admin', 'lecturer') NOT NULL,
  created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ------------------------------------------------------------
-- 2. students  (80 students, 40 per section)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS students (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  student_id VARCHAR(20)  NOT NULL UNIQUE,      -- e.g. RU001
  full_name  VARCHAR(100) NOT NULL,
  section    ENUM('Section 1', 'Section 2') NOT NULL,
  department ENUM('IS', 'IT', 'CS') NOT NULL,   -- Information Systems, IT, Computer Science
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ------------------------------------------------------------
-- 3. courses  (6 courses)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS courses (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  course_code VARCHAR(20)  NOT NULL UNIQUE,     -- e.g. CS101
  course_name VARCHAR(100) NOT NULL,
  created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ------------------------------------------------------------
-- 4. lecturer_courses  (which lecturer teaches which course)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS lecturer_courses (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  lecturer_id INT NOT NULL,
  course_id   INT NOT NULL,
  CONSTRAINT fk_lc_lecturer FOREIGN KEY (lecturer_id)
    REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_lc_course FOREIGN KEY (course_id)
    REFERENCES courses(id) ON DELETE CASCADE,
  CONSTRAINT uq_lecturer_course UNIQUE (lecturer_id, course_id)
);

-- ------------------------------------------------------------
-- 5. attendance  (one row = one student for one class session)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS attendance (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  student_id INT NOT NULL,
  course_id  INT NOT NULL,
  lecturer_id INT NOT NULL,
  section    ENUM('Section 1', 'Section 2') NOT NULL,
  date       DATE NOT NULL,
  class_type ENUM('Lecture', 'Laboratory') NOT NULL,
  status     ENUM('Present', 'Absent') NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_att_student  FOREIGN KEY (student_id)
    REFERENCES students(id) ON DELETE CASCADE,
  CONSTRAINT fk_att_course   FOREIGN KEY (course_id)
    REFERENCES courses(id) ON DELETE CASCADE,
  CONSTRAINT fk_att_lecturer FOREIGN KEY (lecturer_id)
    REFERENCES users(id) ON DELETE CASCADE,
  -- prevent duplicate entries for the same student, course, date, class session
  CONSTRAINT uq_attendance UNIQUE (student_id, course_id, date, class_type)
);
