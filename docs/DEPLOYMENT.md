# CampusConnect CCMS — Production Deployment Guide (Supabase + Render + Vercel)

## 1. Database — Supabase PostgreSQL
1. Create a Supabase project and copy the **Session pooler** PostgreSQL URI (`postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres`).
   - If your password contains special characters like `@`, URL-encode them (e.g., `@` → `%40`).
2. Apply schema & initial seed once:
   ```bash
   npm --prefix backend run migrate
   npm --prefix backend run seed
   ```
   Complete schema lives in `database/postgresql/001_enterprise_schema.sql`.

---

## 2. Backend API — Render
Deploy `backend/` as a Node Web Service (or via `render.yaml`):
- **Root Directory:** `backend`
- **Build Command:** `npm install`
- **Start Command:** `npm start`
- **Health Check Path:** `/api/health`

Required environment variables on Render:
```env
NODE_ENV=production
DB_CLIENT=postgres
PG_SSL=true
DATABASE_URL=postgresql://...
JWT_SECRET=<random-32+-char-secret>
CORS_ORIGIN=https://<your-app>.vercel.app
SEED_ON_BOOT=false
```

---

## 3. Frontend — Vercel
Import the repository on Vercel:
- **Root Directory:** `frontend` (`frontend/vercel.json` handles SPA routing rewrites)
- **Framework Preset:** Vite
- **Environment Variable:**
  ```env
  VITE_API_URL=https://<your-render-service>.onrender.com/api
  ```
After Vercel finishes deploying, ensure your live `https://<your-app>.vercel.app` URL is included in Render's `CORS_ORIGIN` (comma-separated if supporting multiple origins).
