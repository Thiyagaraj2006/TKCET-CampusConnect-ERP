# CampusConnect – College Management System (CCMS)

A complete, full-stack, role-based College ERP web application managing admissions, students, faculty/staff, academics, attendance, finance, examinations, library, hostel, transport, sports, placements, events, payroll, PDF certificates, reports, timetables, assignments, and system administration.

---

## Technology Stack

- **Frontend:** React 19, Vite, Tailwind CSS v4, React Router v7, Recharts, Lucide Icons
- **Backend:** Node.js (v24+), Express.js REST API, JWT Authentication, Role-Based Access Control (RBAC), Multer file uploads, PDFKit (PDF certificates, receipts, payslips, marksheets), SheetJS (`xlsx` for Excel & CSV export)
- **Database:** Embedded SQLite (`node:sqlite`, zero-config local execution with foreign keys enabled) + normalized SQL schemas & migrations provided for **MySQL 8** (`database/mysql/schema.sql`) and **Supabase / PostgreSQL** (`database/supabase/schema.sql`).

---

## Project Structure

```
tkcet/
├── backend/
│   ├── src/
│   │   ├── config/env.js          # Environment configuration
│   │   ├── db/
│   │   │   ├── connection.js      # SQLite connection & transaction helpers
│   │   │   ├── migrate.js         # Automated SQL migration runner
│   │   │   └── seed.js            # Sample data seeder (50 students, 10 faculty, 5 staff)
│   │   ├── middleware/
│   │   │   ├── auth.js            # JWT auth, RBAC, CSRF origin check, audit logs, notifications
│   │   │   └── upload.js          # Safe Multer file upload validation
│   │   ├── routes/                # 21 modular REST API route files
│   │   ├── utils/pdfGenerator.js  # PDFKit generators (certificates, receipts, payslips, marksheets)
│   │   ├── app.js                 # Express app wiring
│   │   └── server.js              # Server bootstrap (runs migrations + seed automatically)
│   ├── tests/api.test.js          # End-to-end API integration test suite
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── components/            # AppLayout (sidebar, topbar, search, notifications) & UI kit
│   │   ├── context/               # AuthContext & ToastContext
│   │   ├── pages/                 # All 20 module pages + Login & Public Admission Form
│   │   ├── services/api.js        # Authenticated fetch & upload client
│   │   └── App.jsx                # Route definitions & ProtectedRoute
│   └── .env.example
├── database/
│   ├── sqlite/migrations/001_initial_schema.sql
│   ├── mysql/schema.sql
│   ├── mysql/migrations/001_initial_schema.sql
│   └── supabase/schema.sql
└── docs/DEPLOYMENT.md
```

---

## Local Development Setup

### Prerequisites
- Node.js `>= 22.0.0` (tested on `v24.17.0` with built-in `node:sqlite`)
- npm `>= 10`

### 1. Install Dependencies
```bash
npm run install:all
```

### 2. Configure Environment (Optional for Local Dev)
Copy the example environment files if you wish to customize ports or secrets:
```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

### 3. Migrate & Seed Sample Data
```bash
npm --prefix backend run migrate
npm --prefix backend run seed
```
*(Running `npm --prefix backend run seed -- --force` resets and re-seeds the local database.)*

### 4. Start Backend & Frontend Servers
In Terminal 1 (API on `http://localhost:5000`):
```bash
npm run dev:backend
```
In Terminal 2 (Frontend on `http://localhost:5173`):
```bash
npm run dev:frontend
```
Open `http://localhost:5173` in your browser. Online public admissions form is also available at `http://localhost:5173/apply`.

---

## Demo Login Credentials (Local Development Only)

All seeded demo accounts use the password **`Campus@123`**:

| Role | Email | Username | Access Scope |
|---|---|---|---|
| **Admin** | `admin@campusconnect.edu` | `admin` | Full system access across all 20 modules & settings |
| **Faculty** | `faculty@campusconnect.edu` | `faculty` | Assigned subjects, attendance, marks entry, assignments, timetable |
| **Staff (Admission)** | `staff@campusconnect.edu` | `staff` | Admission review, verification, & student conversion |
| **Staff (Library)** | `library.staff@campusconnect.edu` | `stf002` | Book catalog, issue, return, renewals, fines |
| **Staff (Hostel)** | `hostel.staff@campusconnect.edu` | `stf003` | Hostels, rooms, bed allocation, complaints |
| **Staff (Transport)** | `transport.staff@campusconnect.edu` | `stf004` | Buses, routes, stops, transport assignments |
| **Staff (Accounts/HR)** | `accounts.staff@campusconnect.edu` | `stf005` | Fees, payments, payroll processing, payslips |
| **Student** | `student@campusconnect.edu` | `student` | Personal dashboard, attendance, fees/receipts, exams, library, hostel, transport, placements, certificates |

---

## Running Tests & Production Build

```bash
# Run backend API integration tests
npm run test:backend

# Build frontend production bundle
npm run build:frontend
```
