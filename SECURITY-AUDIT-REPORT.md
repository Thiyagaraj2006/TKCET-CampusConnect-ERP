# CampusConnect Digital ERP — Security Audit Report

**Audit Date:** 2026-12-01  
**Auditor:** Senior Application Security Engineer & DevSecOps Auditor  
**Scope:** Full-stack audit of `frontend/` (React, Vite, Tailwind CSS), `backend/` (Node.js, Express.js), `database/` (PostgreSQL/Supabase & SQLite), dependencies, and deployment configuration (`render.yaml`, `frontend/vercel.json`, `.github/workflows/ci.yml`).  
**Audit Mode:** Read-only inspection (no source files or database policies were modified).

---

## 1. Executive Summary

CampusConnect Digital ERP demonstrates **strong application-layer security** in its Express.js backend and React frontend:
- Authentication uses `httpOnly`, `sameSite` cookies with `jti` token revocation, `token_version` invalidation, and mandatory `must_change_password` enforcement.
- State-changing requests are protected by custom `Origin` + `X-Requested-With` CSRF middleware.
- SQL queries use parameterized placeholders (`?` → `$1, $2...`), and file uploads/downloads enforce extension/MIME allowlists, magic-byte verification, and path-traversal checks.
- The React frontend has no `dangerouslySetInnerHTML`, `eval()`, or exposed secrets.

However, the audit identified **1 Critical**, **1 High**, **5 Medium**, and **5 Low/Informational** findings—most notably the **complete absence of Row-Level Security (RLS) policies on all PostgreSQL/Supabase tables** and the use of the **vulnerable `xlsx` (`^0.18.5`) package** in both backend and frontend.

---

## 2. Overall Security Assessment

| Severity | Count | Key Areas |
| :--- | :---: | :--- |
| **Critical** | 1 | Missing PostgreSQL/Supabase Row-Level Security (RLS) |
| **High** | 1 | Vulnerable `xlsx` (`^0.18.5`) dependency in backend & frontend |
| **Medium** | 5 | Default seed credentials, missing `GRANT`/`REVOKE` & storage policies, missing Vercel security headers, `npm install` & missing `PG_SSL` in `render.yaml`, EOL `multer` (`1.x`) |
| **Low / Info** | 5 | Dev reset token gating, CORS `*` with credentials, in-memory rate limiter, missing client-side file validation in `AssignmentsPage.jsx`, CI/CD audit & `/events` `RoleRoute` consistency |

**Production Readiness Verdict:** **Conditionally Ready (Not Ready for Supabase Direct/PostgREST Exposure).**  
If deployed with PostgreSQL/Supabase, **Critical Finding #1 (RLS)** must be resolved before production go-live. Replacing `xlsx` and adding `PG_SSL: "true"` + `npm ci` in `render.yaml` are also strongly recommended prior to launch.

---

## 3. Critical Vulnerabilities

### [CRIT-01] Missing Row-Level Security (RLS) on All PostgreSQL/Supabase Tables
- **Affected File(s):** `database/postgresql/001_enterprise_schema.sql` (lines 1–1061), `database/postgresql/002_scholarship_concession_sync.sql` (lines 1–16), `database/postgresql/003_dept_fee_config.sql` (lines 1–23)
- **Severity:** Critical
- **Explanation:** None of the PostgreSQL migration scripts contain `ENABLE ROW LEVEL SECURITY` or `CREATE POLICY` statements. All tables—including `users` (`password_hash`, `token_version`), `password_reset_tokens` (`token_hash`), `revoked_tokens`, `student_fees`, `scholarships`, `fee_concessions`, and `audit_logs`—are created in the `public` schema without RLS.
- **Potential Impact:** In Supabase, tables in the `public` schema without RLS are exposed via the auto-generated PostgREST API (`/rest/v1/...`) to `anon` and `authenticated` roles by default, risking unauthenticated or cross-tenant data exposure and unauthorized modification.
- **Evidence:** Search across `database/postgresql/*.sql` returned `0` matches for `ROW LEVEL SECURITY` and `CREATE POLICY`.
- **Recommended Solution:**
  1. Enable RLS on every table: `ALTER TABLE <table_name> ENABLE ROW LEVEL SECURITY;`
  2. If all database access goes exclusively through the Express backend (using `service_role` or a dedicated DB role), revoke `anon` and `authenticated` access:
     ```sql
     REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
     REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
     ```
  3. Otherwise, define explicit least-privilege `CREATE POLICY` rules per role.
- **Retest Instructions:** Query `pg_tables` (`SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public';`) and verify `rowsecurity = true` for all tables, and confirm unauthenticated `anon` requests to `/rest/v1/users` return `401`/`403` or `[]`.

---

## 4. High-Risk Vulnerabilities

### [HIGH-01] Vulnerable `xlsx` (`^0.18.5`) Package in Backend and Frontend
- **Affected File(s):** `backend/package.json` (line 28), `frontend/package.json` (line 19)
- **Severity:** High
- **Explanation:** Both `backend` and `frontend` depend on `"xlsx": "^0.18.5"`. Version `0.18.5` on the public npm registry has known high-severity vulnerabilities (Prototype Pollution `CVE-2023-30533` and ReDoS `CVE-2024-22363`) with no patched version published to npm.
- **Potential Impact:** Processing untrusted or malformed `.xlsx` files (e.g., during bulk imports or report parsing) can lead to Prototype Pollution or Denial of Service (CPU exhaustion).
- **Evidence:** `"xlsx": "^0.18.5"` in `backend/package.json:28` and `frontend/package.json:19`.
- **Recommended Solution:** Migrate to an actively maintained alternative such as `exceljs`, or install the patched tarball from SheetJS's official CDN if `xlsx` is strictly required.
- **Retest Instructions:** Run `npm --prefix backend audit --audit-level=high` and `npm --prefix frontend audit --audit-level=high` in an online environment and confirm zero high/critical vulnerabilities.

---

## 5. Medium-Risk Vulnerabilities

### [MED-01] Hardcoded Default Password in Database Seed Script
- **Affected File(s):** `backend/src/db/seed.js` (lines 8, 19)
- **Severity:** Medium (High if `SEED_ON_BOOT=true` in production)
- **Explanation:** `seedDatabase()` uses a hardcoded `PASSWORD_DEFAULT` (`'Campus@123'`—redacted in production) for all seeded accounts, including Admin, Management, Principal, and Finance.
- **Potential Impact:** If `SEED_ON_BOOT=true` is accidentally enabled in staging/production, privileged accounts are created with a publicly known password.
- **Evidence:** `backend/src/db/seed.js:8`: `const PASSWORD_DEFAULT = ...;`
- **Recommended Solution:** Require an environment variable (e.g., `SEED_ADMIN_PASSWORD`) or generate a random one-time password logged once during local seeding, and block `SEED_ON_BOOT=true` when `NODE_ENV=production`.
- **Retest Instructions:** Start the server with `NODE_ENV=production` and `SEED_ON_BOOT=true` and verify it refuses to seed with a default password.

### [MED-02] Missing `GRANT`/`REVOKE` & Supabase Storage Bucket Policies
- **Affected File(s):** `database/postgresql/001_enterprise_schema.sql`
- **Severity:** Medium
- **Explanation:** No `REVOKE` statements restrict `PUBLIC`, `anon`, or `authenticated` roles on `public` schema objects, and no `storage.buckets` / `storage.objects` policies are defined in SQL.
- **Potential Impact:** If Supabase Storage is enabled, buckets/objects lack declarative access-control policies in version control.
- **Evidence:** `0` occurrences of `REVOKE` or `storage.objects` in `database/postgresql/*.sql`.
- **Recommended Solution:** Add explicit `REVOKE` statements for `PUBLIC`/`anon` and version-control Supabase Storage bucket policies if S3/Supabase Storage is used.
- **Retest Instructions:** Inspect `database/postgresql/` migrations for explicit `REVOKE` and storage policy definitions.

### [MED-03] Missing HTTP Security Headers in `frontend/vercel.json`
- **Affected File(s):** `frontend/vercel.json` (lines 1–20)
- **Severity:** Medium
- **Explanation:** `vercel.json` configures `rewrites` (lines 6–19) but defines no `headers` block.
- **Potential Impact:** Static frontend assets served by Vercel lack `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options`, and `Referrer-Policy`.
- **Evidence:** `frontend/vercel.json:1-20` contains only `rewrites`.
- **Recommended Solution:** Add a `headers` array in `frontend/vercel.json` setting `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Referrer-Policy: strict-origin-when-cross-origin`.
- **Retest Instructions:** Deploy to Vercel (or inspect `vercel.json`) and run `curl -I https://<frontend-domain>/` to verify security headers are present.

### [MED-04] `render.yaml` Uses `npm install` and Omits `PG_SSL`
- **Affected File(s):** `render.yaml` (lines 7, 15–18)
- **Severity:** Medium
- **Explanation:** `buildCommand` uses `npm install` instead of `npm ci`, and `envVars` omits `PG_SSL: "true"` (which `docs/DEPLOYMENT.md:26` lists as required for PostgreSQL).
- **Potential Impact:** `npm install` can resolve unpinned transitive dependencies; omitting `PG_SSL=true` risks unencrypted or failing database connections.
- **Evidence:** `render.yaml:7` (`buildCommand: npm install`), `render.yaml:15-18` (no `PG_SSL`).
- **Recommended Solution:** Change `buildCommand` to `npm ci` and add `PG_SSL: "true"` in `render.yaml`.
- **Retest Instructions:** Verify `render.yaml` uses `npm ci` and includes `PG_SSL: "true"`.

### [MED-05] End-of-Life `multer` (`^1.4.5-lts.1`) in Backend
- **Affected File(s):** `backend/package.json` (line 25)
- **Severity:** Medium
- **Explanation:** `multer` 1.x is end-of-life and has known DoS/memory-handling issues on malformed multipart requests.
- **Potential Impact:** Potential denial of service via crafted multipart upload requests.
- **Evidence:** `backend/package.json:25`: `"multer": "^1.4.5-lts.1"`.
- **Recommended Solution:** Upgrade to `multer` 2.x (or an actively maintained multipart parser) and test all upload routes.
- **Retest Instructions:** Run `npm --prefix backend test` after upgrading `multer` to verify upload endpoints pass.

---

## 6. Low-Risk & Informational Findings

| ID | Finding | File(s) | Severity | Recommended Solution |
| :--- | :--- | :--- | :--- | :--- |
| **LOW-01** | `devResetToken` returned in `/api/auth/forgot-password` whenever `NODE_ENV !== 'production'` | `backend/src/routes/auth.routes.js:134-141` | Low | Gate behind `ALLOW_DEV_RESET_TOKEN=true` AND `env.nodeEnv === 'development'`. |
| **LOW-02** | `CORS_ORIGIN` wildcard `*` allowed alongside `credentials: true` | `backend/src/app.js:73-82` | Low | Reject `*` in `env.corsOrigins` when `credentials: true` is enabled. |
| **LOW-03** | In-memory rate limiter (`new Map()`) not shared across horizontal instances | `backend/src/middleware/rateLimit.js:8-26` | Low | Use Redis-backed rate limiting if scaling to multiple backend instances. |
| **LOW-04** | Missing `accept` attribute, size check, and `try/catch` in `AssignmentsPage.jsx` upload handler | `frontend/src/pages/AssignmentsPage.jsx:86-93, 242, 259` | Low | Add `accept=".pdf,.doc,.docx,.zip"`, client-side size check, and `try/catch` with `toast.error`. |
| **INFO-01** | `/events` route not wrapped in `<RoleRoute>` (currently open to all roles, so no bypass) | `frontend/src/App.jsx:154` | Info | Wrap `<EventsPage />` in `<RoleRoute routeKey="events">` for consistency. |
| **INFO-02** | Hardcoded production Render URL in `frontend/vercel.json` rewrites | `frontend/vercel.json:8-14` | Info | Use environment-specific `VITE_API_URL` for preview/staging environments. |
| **INFO-03** | No `npm audit` or secret-scanning step in CI | `.github/workflows/ci.yml:9-60` | Info | Add `npm audit --audit-level=high` and secret scanning to CI. |

---

## 7. Frontend Audit Results
- **XSS:** No `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `eval()`, `new Function()`, `document.write()`, or `javascript:` URIs found in `frontend/src/`.
- **Secrets & Env:** Only `frontend/.env.example` exists (`VITE_API_URL=/api`, `VITE_APP_NAME=CampusConnect Digital ERP`). No hardcoded API keys or secrets found.
- **Session & Storage:** Uses `credentials: 'include'` (HttpOnly cookies) with `X-Requested-With: CampusConnect`. Legacy `ccms_token` entries in `localStorage`/`sessionStorage` are cleared by `clearLegacyTokens()` in `frontend/src/services/api.js`.
- **RBAC UI:** `ProtectedRoute`, `RoleRoute`, and `NAV_ITEMS` properly restrict UI navigation and enforce `must_change_password`.

---

## 8. Backend API Audit Results
- **SQL Injection:** All queries use parameterized `?` placeholders (safely translated to `$1, $2...` for PostgreSQL in `backend/src/db/connection.js`). Dynamic `ORDER BY` in `students.routes.js:33-35` uses a strict `Set` allowlist.
- **CSRF:** `csrfProtection` in `backend/src/middleware/auth.js:437-449` validates `Origin` against `env.corsOrigins` and requires `X-Requested-With: CampusConnect` on state-changing cookie-authenticated requests.
- **File Uploads & Downloads:** `backend/src/middleware/upload.js:27-93` enforces folder allowlists, 10MB max size, extension + MIME allowlists, and `verifyFileMagicBytes()`. `resolveSafeLocalUpload()` in `backend/src/services/storage.js:95-100` prevents path traversal.
- **Data Leakage:** `settings.routes.js:128, 156` strips `password_hash` and `password_reset_tokens` from backups. Global error handler in `backend/src/app.js:168-175` masks 5xx details in `production`.

---

## 9. Supabase Database and RLS Audit
- **Confirmed Gap (`CRIT-01`):** `database/postgresql/001_enterprise_schema.sql`, `002_scholarship_concession_sync.sql`, and `003_dept_fee_config.sql` have **no RLS enabled** and **no `REVOKE` statements** for `anon`/`authenticated`.
- **Storage:** No Supabase Storage bucket/object policies are defined in SQL.

---

## 10. Authentication and Authorization Audit
- **JWT & Revocation:** Production enforces `JWT_SECRET` >= 32 chars. Tokens include `jti` (revoked on `/logout` via `revoked_tokens`) and `tv` (`token_version` incremented on password change/reset).
- **Role & Designation Enforcement:** All routes except the 6 intentionally public endpoints (`auth/login`, `auth/forgot-password`, `auth/reset-password`, `admissions/options`, `admissions` POST, `certificates/verify/:code`) enforce `authenticate` and role/designation/department-scope checks.
- **Password Reset Enforcement:** `must_change_password` blocks all ERP endpoints until `/api/auth/change-password` succeeds.

---

## 11. Dependency Audit
- **Offline Note:** `npm audit` could not reach `registry.npmjs.org` from the offline audit sandbox (`ENOTFOUND registry.npmjs.org`).
- **Lockfile / Manifest Findings:**
  - `xlsx` (`^0.18.5`) in `backend/package.json:28` and `frontend/package.json:19` → **High** (`CRIT`/`HIGH-01`).
  - `multer` (`^1.4.5-lts.1`) in `backend/package.json:25` → **Medium** (`MED-05`).
  - Missing `audit` scripts in `package.json`, `backend/package.json`, and `frontend/package.json`.

---

## 12. Deployment Security Audit
- **Backend Headers:** `helmet` is enabled in `backend/src/app.js:68-72` with `frameguard: { action: 'sameorigin' }`, `xContentTypeOptions: true`, and `crossOriginResourcePolicy: { policy: 'cross-origin' }`. `trust proxy` is set to `1`.
- **Frontend Headers (`MED-03`):** `frontend/vercel.json` lacks a `headers` block.
- **Render Config (`MED-04`):** `render.yaml` uses `npm install` instead of `npm ci` and omits `PG_SSL: "true"`.

---

## 13. Recommended Fixes (Prioritized Remediation Plan)

1. **Immediate (Before Production):**
   - Enable RLS on all PostgreSQL/Supabase tables and revoke `anon`/`authenticated` privileges (`CRIT-01`, `MED-02`).
   - Replace `xlsx` (`^0.18.5`) with `exceljs` or a patched SheetJS build (`HIGH-01`).
   - Update `render.yaml` to use `npm ci` and set `PG_SSL: "true"` (`MED-04`).
2. **Short-Term (Sprint 1):**
   - Add security headers to `frontend/vercel.json` (`MED-03`).
   - Require `SEED_ADMIN_PASSWORD` / block `SEED_ON_BOOT=true` in production (`MED-01`).
   - Upgrade `multer` to `2.x` (`MED-05`).
3. **Hardening (Ongoing):**
   - Gate `devResetToken` behind `ALLOW_DEV_RESET_TOKEN=true` (`LOW-01`), disallow `*` in CORS with credentials (`LOW-02`), add client-side validation to `AssignmentsPage.jsx` (`LOW-04`), wrap `/events` in `RoleRoute` (`INFO-01`), and add `npm audit` to CI (`INFO-03`).

---

## 14. Retesting Results
*Pending remediation.* No source files or database policies were modified during this initial audit. Re-run `backend/tests/` (`api.test.js`, `enterprise.test.js`, `postgres-compat.test.js`), `frontend/tests/`, `npm audit`, and RLS verification queries after applying fixes.

---

## 15. Final Security Assessment
CampusConnect Digital ERP has a **well-engineered Express/React security baseline** (parameterized SQL, CSRF protection, HttpOnly cookies, token revocation, magic-byte upload validation, and path-traversal protection). However, **it is not ready for production on Supabase** until **RLS is enabled on all PostgreSQL tables (`CRIT-01`)** and **`xlsx` (`HIGH-01`)** is replaced or patched.
