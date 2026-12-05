# Attendance Management System

A simple web application for recording student attendance, built for the
Computer Science Department at Arsi University (Group 8 mini project).

The system handles **80 students** across **2 sections** and **6 courses**,
with students belonging to a **department (IS, IT or CS)**, and two user
roles: **Administrator** and **Lecturer**.

## Technologies

| Technology | Purpose |
|---|---|
| HTML, CSS, JavaScript | Frontend pages, forms and validation |
| Node.js + Express.js | Backend server and routes |
| MySQL | Database |
| express-session | Keeps users logged in |
| bcrypt | Hashes passwords |

No React, Next.js or MongoDB - only the stack above.

## Features

- User registration and login (sessions, two roles)
- Form validation on both the client and the server
- CRUD operations (students, courses, lecturers, assignments)
- Attendance recording: Present / Absent per student, saved to MySQL
- Export a saved attendance session to Excel (.xlsx)
- Duplicate attendance prevention for the same class session
- Error handling (400, 401, 403, 404, 409, 500)
- Basic security: bcrypt, parameterized SQL queries, httpOnly session cookie, role checks, XSS-escaped output

## User roles

**Administrator**
- Add and manage students (Section 1 / Section 2)
- Add courses and lecturers
- Assign courses to lecturers
- View all saved attendance records

**Lecturer**
- Log in with lecturer credentials
- Select an assigned course, section, class type and date
- Mark students Present or Absent and save
- View their own attendance records

## Project structure

```
webproject/
├── frontend/
│   ├── login.html
│   ├── admin.html
│   ├── lecturer.html
│   ├── attendance.html
│   ├── css/style.css
│   └── js/  (login.js, admin.js, lecturer.js, attendance.js)
├── backend/
│   ├── server.js
│   ├── database.js
│   ├── auth.js
│   ├── admin.js
│   └── attendance.js
├── database/
│   └── schema.sql
├── package.json
└── .env
```

## Getting started

1. **Start MySQL** (e.g. from XAMPP).
2. **Create the database and tables:**
   ```bash
   mysql -u root < database/schema.sql
   ```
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
