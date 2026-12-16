# ARU SAMS

Attendance management for the Computer Science Department at Arsi University. Teachers take attendance for their classes, students check their own record, and administrators keep departments, courses and accounts in order.

It is a small Node/Express app with a MySQL database and a plain Bootstrap front end. No build step - the files in `frontend/` are served as they are.

This started as a Group 8 web programming project.

## Requirements

- Node.js (tested on Node 20)
- MySQL 8 or MariaDB (XAMPP works fine)
- npm

## Getting started

**1. Start the database**

Start MySQL first. On XAMPP that is the MySQL button in the control panel.

**2. Create the database**

For a fresh install:

```bash
mysql -u root < database/schema.sql
```

PowerShell does not support `<` redirection. Use this instead:

```powershell
Get-Content database\schema.sql | mysql -u root
```

If you already have a database from an older version of the project, run the migrations you are missing, in order:

```bash
mysql -u root attendance_db < database/migrate_v2.sql
mysql -u root attendance_db < database/migrate_v3.sql
mysql -u root attendance_db < database/migrate_v4.sql
```

v2 adds departments, schedules and student accounts. v3 adds the QR session table. v4 adds the teacher department column. Each one keeps your existing data.

**3. Create a `.env` file** in the project root:

```
PORT=3000
SESSION_SECRET=change-this-to-a-long-random-string

DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=
DB_NAME=attendance_db

ADMIN_USERNAME=admin
ADMIN_PASSWORD=Admin@123
```

Optional, only needed for HTTPS (see the QR section):

```
SSL_KEY_FILE=C:\certs\192.168.1.20-key.pem
SSL_CERT_FILE=C:\certs\192.168.1.20.pem
PUBLIC_ORIGIN=https://192.168.1.20:3000
```

**4. Install and run**

```bash
npm install
npm start
```

Open http://localhost:3000.

## Accounts

- **Admin** - `admin` / `Admin@123` by default. The account is created automatically on first start if no admin exists. Change `ADMIN_PASSWORD` before using this anywhere real.
- **Teachers** - created by an admin under Teachers. Each teacher is assigned to a department.
- **Students** - the admin adds the student record first. The student then clicks Register on the login page and sets a password using their student ID. Students never receive a password from the admin.

## What's in the app

The role hierarchy is Admin > Teacher > Student, and it is enforced on the server, not just in the UI.

- **Admin** (`admin.html`) manages departments, students, teachers, courses and teacher-course assignments. It also has the attendance records and reports.
- **Teacher** (`lecturer.html`) has exactly three sections: QR Code, Start Class and Records. Start Class keeps the manual attendance form and the weekly timetable. Records has attendance history with course, section and date filters, full-sheet export and the custom report.
- **Student** (`student.html`) sees attendance per subject, every saved session, and the QR scanner.
- `attendance.html` is the manual Present/Absent page a teacher opens from Start Class.
- `projector.html` is the full-screen QR display for the classroom.

Excel exports (`.xlsx`) are available for a single session, a whole course sheet, and filtered reports.

## QR attendance

A teacher picks a course, section, class type and date, then generates a QR session. The QR code contains a short-lived token from the server - not a student ID - and it refreshes every 30 seconds. A session lasts 10 minutes.

Students scan the code from their dashboard. The server checks the session, the token, the student's section and the course assignment, then saves the student as Present. A student can only ever mark themselves; the student ID comes from their login, never from the request.

When the teacher ends the session, everyone in the section who did not scan is recorded as Absent. Existing attendance rows are not overwritten - the `attendance` unique key and a transaction handle that.

The token is stored as a SHA-256 hash in the database. Only a logged-in student who scans the current code can be marked, and closed or expired sessions are rejected.

### Camera on Android

Chrome (and other browsers) only allow camera access on HTTPS or localhost. To test from an Android phone over the local network you need a certificate. With mkcert:

```bash
mkcert -install
mkcert 192.168.1.20 localhost
```

Put the generated files in `.env` as `SSL_KEY_FILE` and `SSL_CERT_FILE`, restart the server, and open `https://192.168.1.20:3000` on the phone. Without those variables the server runs on plain HTTP as before.

If the QR links should point somewhere else (a proxy, tunnel or real domain), set `PUBLIC_ORIGIN`. Otherwise the app uses the host from the request, so there are no hard-coded localhost URLs.

## Project layout

```
webproject/
├── frontend/
│   ├── login.html, register.html
│   ├── admin.html          admin dashboard
│   ├── lecturer.html       teacher dashboard (QR, start class, records)
│   ├── attendance.html     manual attendance page
│   ├── student.html        student portal and QR scanner
│   ├── projector.html      classroom QR display
│   ├── img/logo.jpeg
│   ├── vendor/             Bootstrap 5.3 and html5-qrcode
│   ├── css/                theme.css (brand + Bootstrap overrides), style.css
│   └── js/                 one script per page
├── backend/
│   ├── server.js           Express setup and route mounting
│   ├── database.js         MySQL pool and default admin seed
│   ├── auth.js             login, registration, sessions, role checks
│   ├── admin.js            admin routes
│   ├── attendance.js       teacher routes
│   ├── student.js          student routes
│   ├── qr.js               QR sessions, scans and absent handling
│   ├── reporting.js        report queries and Excel workbooks
│   └── utils.js            shared constants and validators
├── database/
│   ├── schema.sql          full schema for a fresh database
│   ├── migrate_v2.sql      departments, schedules, student accounts
│   ├── migrate_v3.sql      QR sessions
│   └── migrate_v4.sql      teacher departments
├── docs/                   project report
├── package.json
└── .env                    local settings (not committed)
```

## Notes and gotchas

- Sessions use the default in-memory store. Restarting the server logs everyone out. Use a real session store before deploying.
- The current QR token is cached in memory so the dashboard and projector show the same code. Run a single server process; a restart simply rotates the code.
- The server exits on startup if it cannot reach MySQL. Check that the database is running and `.env` is correct.
- On phones, tables scroll inside their card instead of the whole page, and the teacher/admin sidebar becomes a drawer below 992px.
- The default admin password is in `.env`. Change it.

## License

MIT - see [LICENSE](LICENSE).
