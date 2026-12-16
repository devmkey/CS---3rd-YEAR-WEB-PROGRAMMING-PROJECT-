-- ============================================================
-- Attendance Management System
-- Arsi University - Computer Science Department
-- Full schema for a fresh database.
-- Already have a database? Run database/migrate_v2.sql instead.
-- ============================================================

CREATE DATABASE IF NOT EXISTS attendance_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE attendance_db;

-- ------------------------------------------------------------
-- 1. departments  (managed by the admin)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS departments (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  code       VARCHAR(10)  NOT NULL UNIQUE,      -- e.g. CS
  name       VARCHAR(100) NOT NULL,             -- e.g. Computer Science
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

INSERT IGNORE INTO departments (code, name) VALUES
  ('IS', 'Information Systems'),
  ('IT', 'Information Technology'),
  ('CS', 'Computer Science');

-- ------------------------------------------------------------
-- 2. students  (80 students, 40 per section)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS students (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  student_id VARCHAR(20)  NOT NULL UNIQUE,      -- e.g. RU001 or UGR/14494/15
  full_name  VARCHAR(100) NOT NULL,
  section    ENUM('Section 1', 'Section 2') NOT NULL,
  department VARCHAR(10)  NOT NULL,             -- department code (IS, IT, CS ...)
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_students_department FOREIGN KEY (department)
    REFERENCES departments(code) ON UPDATE CASCADE ON DELETE RESTRICT,
  INDEX idx_students_section (section)
) ENGINE=InnoDB;

-- ------------------------------------------------------------
-- 3. users  (admin, lecturer/teacher and student accounts)
--    student_id links a student login to its student record.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  username      VARCHAR(50)  NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,          -- bcrypt hash, never plain text
  full_name     VARCHAR(100) NOT NULL,
  role          ENUM('admin', 'lecturer', 'student') NOT NULL,
  department    VARCHAR(10)  NULL,                -- teachers: their department code
  student_id    INT NULL UNIQUE,                -- only set for student accounts
  created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_users_student FOREIGN KEY (student_id)
    REFERENCES students(id) ON DELETE CASCADE,
  CONSTRAINT fk_users_department FOREIGN KEY (department)
    REFERENCES departments(code) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB;

-- ------------------------------------------------------------
-- 4. courses  (subjects taught in the department)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS courses (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  course_code   VARCHAR(20)  NOT NULL UNIQUE,   -- e.g. CS101
  course_name   VARCHAR(100) NOT NULL,
  department_id INT NULL,                       -- owning department
  created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_courses_department FOREIGN KEY (department_id)
    REFERENCES departments(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- ------------------------------------------------------------
-- 5. lecturer_courses  (which teacher teaches which course)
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
) ENGINE=InnoDB;

-- ------------------------------------------------------------
-- 6. schedules  (weekly class timetable for teachers)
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

-- ------------------------------------------------------------
-- 7. attendance  (one row = one student for one class session)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS attendance (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  student_id  INT NOT NULL,
  course_id   INT NOT NULL,
  lecturer_id INT NOT NULL,
  section     ENUM('Section 1', 'Section 2') NOT NULL,
  date        DATE NOT NULL,
  class_type  ENUM('Lecture', 'Laboratory') NOT NULL,
  status      ENUM('Present', 'Absent') NOT NULL,
  created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_att_student  FOREIGN KEY (student_id)
    REFERENCES students(id) ON DELETE CASCADE,
  CONSTRAINT fk_att_course   FOREIGN KEY (course_id)
    REFERENCES courses(id) ON DELETE CASCADE,
  CONSTRAINT fk_att_lecturer FOREIGN KEY (lecturer_id)
    REFERENCES users(id) ON DELETE CASCADE,
  -- prevent duplicate entries for the same student, course, date, class session
  CONSTRAINT uq_attendance UNIQUE (student_id, course_id, date, class_type),
  INDEX idx_attendance_session (course_id, section, date, class_type)
) ENGINE=InnoDB;

-- ------------------------------------------------------------
-- 8. qr_sessions  (QR attendance sessions started by a teacher)
--    The QR token itself is only stored as a SHA-256 hash.
--    Scanned attendance is written to the attendance table above.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS qr_sessions (
  id               INT AUTO_INCREMENT PRIMARY KEY,
  lecturer_id      INT NOT NULL,
  course_id        INT NOT NULL,
  section          ENUM('Section 1', 'Section 2') NOT NULL,
  class_type       ENUM('Lecture', 'Laboratory') NOT NULL,
  date             DATE NOT NULL,
  token_hash       CHAR(64) NOT NULL,               -- sha256 of the current QR token
  token_expires_at DATETIME NOT NULL,               -- rotates every 30 seconds
  status           ENUM('active', 'closed') NOT NULL DEFAULT 'active',
  started_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at       DATETIME NOT NULL,               -- started_at + 10 minutes
  closed_at        DATETIME NULL,
  CONSTRAINT fk_qr_lecturer FOREIGN KEY (lecturer_id)
    REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_qr_course FOREIGN KEY (course_id)
    REFERENCES courses(id) ON DELETE CASCADE,
  CONSTRAINT uq_qr_token UNIQUE (token_hash),
  INDEX idx_qr_active (status, expires_at),
  INDEX idx_qr_class (course_id, section, date, class_type)
) ENGINE=InnoDB;
