# Attendance Management System

A web application for recording student attendance, built for the
Computer Science Department at Arsi University (Group 8 mini project).

The system handles **80 students** across **2 sections** and **6 courses**,
with students belonging to a **department (IS, IT or CS)**, and three
hierarchical user roles: **Administrator**, **Teacher (Lecturer)** and
**Student**.

## Technologies

| Technology | Purpose |
|---|---|
| HTML, CSS, JavaScript | Frontend pages, forms and validation |
| Bootstrap 5 | Layout, components and responsive design |
| qrcode + html5-qrcode | QR code generation (server) and camera scanning (browser) |
| Node.js + Express.js | Backend server and routes |
| MySQL | Database |
| express-session | Keeps users logged in |
| bcrypt | Hashes passwords |
| ExcelJS | Excel (.xlsx) attendance sheets and reports |

No React, Next.js or MongoDB - only the stack above.

## Features

- User login and student self-registration (sessions, three roles)
- Department management (code, name) linked to students and courses
- CRUD for students, courses/subjects, teachers and course assignments
- Weekly class schedules, with an automatic timetable generator
- Attendance recording: Present / Absent per student, saved to MySQL
- Attendance **editing** for already saved sessions
- QR attendance: the teacher projects a rotating QR code, students scan it and
  are marked Present, and closing the session marks everyone else Absent
- Excel exports: one session, a full course attendance sheet, and reports
- Customized attendance reports with filters (course, section, department,
  student, class type, status, date range)
- Student portal: each student sees their attendance per subject
- Duplicate attendance prevention for the same class session
- Error handling (400, 401, 403, 404, 409, 500)
- Basic security: bcrypt, parameterized SQL queries, httpOnly session cookie,
  role checks, XSS-escaped output

## User roles (hierarchical rights)

The hierarchy is **Admin > Teacher > Student**, enforced on the server.

| Role | Rights |
|---|---|
| **Administrator** | Everything: departments, students, teachers, courses, assignments, schedules, all attendance records and reports |
| **Teacher (Lecturer)** | Only their own assigned subjects: take/edit attendance, manage their own schedule, export attendance sheets, run reports on their own records |
| **Student** | Only their own attendance: summary per subject and every saved session |

> The database role name for a teacher is `lecturer`; the UI calls them
> "Teachers".

## Getting started

1. **Start MySQL** (e.g. from XAMPP).
2. **Create the database and tables:**
   - Fresh install:
     ```bash
     mysql -u root < database/schema.sql
     ```
   - Already using the old version of this project? Run the migration once:
     ```bash
     mysql -u root attendance_db < database/migrate_v2.sql
     ```
     It keeps all existing students, courses, users and attendance, and adds
     departments, schedules, course departments and student accounts.
   - Upgrading to QR attendance? Run the v3 migration once:
     ```bash
     mysql -u root attendance_db < database/migrate_v3.sql
     ```
     It only adds the `qr_sessions` table.
   - Assigning teachers to departments? Run the v4 migration once:
     ```bash
     mysql -u root attendance_db < database/migrate_v4.sql
     ```
     It adds a nullable `department` column to `users`.
3. **Configure `.env`** (database user, password, port, session secret).
4. **Install dependencies and start:**
   ```bash
   npm install
   npm start
   ```
5. Open **http://localhost:3000** in the browser.

### Default admin login

- **Username:** `admin`
- **Password:** `Admin@123`

Change `ADMIN_PASSWORD` in `.env` before real use. The admin account is created
automatically on first start when no admin exists.

### Student accounts

Students do not get a password from the admin. The admin adds the student
record first, then the student opens **Register** on the login page and chooses
a password with their student ID.

## QR attendance

1. The teacher opens **Teacher Dashboard → QR Code**, selects course, section,
   class type and date, and clicks **Generate QR Session**.
2. The QR code contains a short-lived, server-generated token (refreshed every
   30 seconds - never a student id). A session lasts 10 minutes.
3. Students open **My Attendance → QR Attendance → Scan QR code** and scan the
   projected code. Scanning the code with the phone camera also works:
   `student.html#qr=...` marks the logged-in student automatically.
4. The teacher clicks **End Session**. Scanned students stay Present and every
   other student of the section is inserted as Absent. Existing attendance rows
   are never overwritten (the `attendance` unique key and a transaction protect
   this).

The QR display can be opened full-screen with **Open Projector**
(`projector.html`) - it shows no student information.

### Camera access (Android Chrome)

Browsers only allow the camera on HTTPS (or localhost). For testing over the
local network, use a certificate, for example with mkcert:

```bash
mkcert -install
mkcert 192.168.1.20 localhost
```

Then add to `.env`:

```
SSL_KEY_FILE=C:\certs\192.168.1.20-key.pem
SSL_CERT_FILE=C:\certs\192.168.1.20.pem
```

Restart the server and open `https://192.168.1.20:3000` on the phone. Without
these two variables the server keeps running on plain HTTP exactly as before.
Set `PUBLIC_ORIGIN=https://192.168.1.20:3000` if the QR links should use a
different public address (proxy, tunnel or production domain).

## Project structure

```
webproject/
├── frontend/
│   ├── login.html, register.html
│   ├── admin.html          admin dashboard (all management panels)
│   ├── lecturer.html       teacher dashboard (QR code, start class, records)
│   ├── attendance.html     take/edit attendance
│   ├── student.html        student attendance portal + QR scanner
│   ├── projector.html      classroom QR display
│   ├── img/logo.jpeg
│   ├── vendor/bootstrap/bootstrap.min.css
│   ├── vendor/html5-qrcode/html5-qrcode.min.js
│   ├── css/theme.css       brand theme and Bootstrap overrides
│   ├── css/style.css
│   └── js/  (login.js, register.js, admin.js, lecturer.js, attendance.js, student.js, projector.js)
├── backend/
│   ├── server.js           Express setup and route mounting
│   ├── database.js         MySQL pool and default admin seed
│   ├── auth.js             login, registration, sessions, role hierarchy
│   ├── admin.js            admin routes
│   ├── attendance.js       teacher routes
│   ├── student.js          student routes
│   ├── qr.js               QR sessions, scans and absent handling
│   ├── reporting.js        reports, attendance sheets and Excel helpers
│   └── utils.js            shared constants and validators
├── database/
│   ├── schema.sql          full schema for a fresh database
│   ├── migrate_v2.sql      upgrade for an existing database
│   ├── migrate_v3.sql      adds QR attendance sessions
│   └── migrate_v4.sql      assigns teachers to departments
├── package.json
└── .env
```
