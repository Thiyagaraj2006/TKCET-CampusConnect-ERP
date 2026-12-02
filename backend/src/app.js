import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import path from 'path';
import { env } from './config/env.js';
import { queryOne } from './db/connection.js';
import { authenticate, csrfProtection, matchesDesignation } from './middleware/auth.js';

import authRoutes from './routes/auth.routes.js';
import dashboardRoutes from './routes/dashboard.routes.js';
import studentsRoutes from './routes/students.routes.js';
import admissionsRoutes from './routes/admissions.routes.js';
import staffRoutes from './routes/staff.routes.js';
import academicsRoutes from './routes/academics.routes.js';
import attendanceRoutes from './routes/attendance.routes.js';
import timetableRoutes from './routes/timetable.routes.js';
import assignmentsRoutes from './routes/assignments.routes.js';
import feesRoutes from './routes/fees.routes.js';
import examsRoutes from './routes/exams.routes.js';
import libraryRoutes from './routes/library.routes.js';
import hostelRoutes from './routes/hostel.routes.js';
import transportRoutes from './routes/transport.routes.js';
import sportsRoutes from './routes/sports.routes.js';
import placementsRoutes from './routes/placements.routes.js';
import eventsRoutes from './routes/events.routes.js';
import payrollRoutes from './routes/payroll.routes.js';
import certificatesRoutes from './routes/certificates.routes.js';
import reportsRoutes from './routes/reports.routes.js';
import settingsRoutes from './routes/settings.routes.js';
import uploadsRoutes from './routes/uploads.routes.js';
import { fetchS3ObjectBuffer, getStorageConfig, resolveSafeLocalUpload } from './services/storage.js';
import procurementRoutes from './routes/procurement.routes.js';
import recruitmentRoutes from './routes/recruitment.routes.js';
import auditRoutes from './routes/audit.routes.js';
import deansRoutes from './routes/deans.routes.js';

const PUBLIC_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

async function safeSendUpload(req, res, { forceAttachment = false } = {}) {
  const rel = `${req.baseUrl || ''}${req.path || ''}`.replace(/^\/?uploads\/?/, '').replace(/^\/+/, '');
  const resolved = resolveSafeLocalUpload(rel);
  if (resolved) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (forceAttachment) {
      res.setHeader('Content-Disposition', `attachment; filename="${path.basename(resolved)}"`);
    }
    return res.sendFile(resolved);
  }

  const cfg = getStorageConfig();
  if (cfg.driver === 's3') {
    const buf = await fetchS3ObjectBuffer(rel);
    if (buf) {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (forceAttachment) {
        res.setHeader('Content-Disposition', `attachment; filename="${path.basename(rel)}"`);
      }
      return res.send(buf);
    }
  }
  return res.status(404).json({ error: 'File not found' });
}

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    frameguard: { action: 'sameorigin' },
    xContentTypeOptions: true,
  }));
  app.use(cors({
    origin(origin, callback) {
      if (!origin || env.corsOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
  }));
  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true }));
  app.use(csrfProtection);

  // Public college logo & image-only photos; private folders (resumes, assignments, admissions) require authentication
  app.get('/uploads/tkcet-logo.jpg', (req, res) => safeSendUpload(req, res));
  app.get('/uploads/photos/:filename', (req, res) => {
    const ext = path.extname(req.params.filename || '').toLowerCase();
    if (!PUBLIC_IMAGE_EXTS.has(ext)) {
      return res.status(403).json({ error: 'Unsupported photo format' });
    }
    return safeSendUpload(req, res);
  });
  app.get('/uploads/:folder/:filename', authenticate, async (req, res) => {
    const folder = String(req.params.folder || '');
    const filename = String(req.params.filename || '');
    const user = req.user;
    if (folder === 'admissions' && !(user.role === 'Admin' || user.is_institution_leader || (user.role === 'Staff' && matchesDesignation(user.staff_designation, ['Admission'])))) {
      return res.status(403).json({ error: 'Admission documents are restricted to Admission & Executive staff' });
    }
    if (folder === 'resumes' && !(user.role === 'Admin' || user.is_institution_leader || user.role === 'Student' || (user.role === 'Staff' && matchesDesignation(user.staff_designation, ['Placement', 'HR'])))) {
      return res.status(403).json({ error: 'Resume access is restricted' });
    }
    if (folder === 'assignments' && !['Admin', 'Faculty', 'Student'].includes(user.role) && !user.is_institution_leader) {
      return res.status(403).json({ error: 'Assignment files are restricted to Academic users' });
    }

    // Per-owner file access check when Students access private uploaded resumes/assignments (fail-closed)
    if (user.role === 'Student' && ['resumes', 'assignments'].includes(folder)) {
      const rec = await queryOne('SELECT uploaded_by, student_id FROM file_uploads WHERE stored_path = ?', [`${folder}/${filename}`]);
      if (!rec || (Number(rec.uploaded_by) !== Number(user.id) && Number(rec.student_id) !== Number(user.student_id))) {
        return res.status(403).json({ error: 'Access denied: cannot download another student’s private upload' });
      }
    }

    return safeSendUpload(req, res, { forceAttachment: true });
  });
  app.get('/uploads/*', authenticate, (req, res) => {
    if (req.user.role !== 'Admin' && !req.user.is_institution_leader) {
      return res.status(403).json({ error: 'Access denied to arbitrary upload paths' });
    }
    return safeSendUpload(req, res, { forceAttachment: true });
  });

  app.get('/api/health', async (_req, res) => {
    try {
      const probe = await queryOne('SELECT 1 AS ok');
      if (!probe || probe.ok !== 1) {
        return res.status(503).json({ status: 'degraded', database: 'unavailable', service: 'CampusConnect CCMS API' });
      }
      return res.json({
        status: 'ok',
        database: 'connected',
        dbClient: env.dbClient,
        service: 'CampusConnect CCMS API',
        environment: env.nodeEnv,
        timestamp: new Date().toISOString(),
      });
    } catch {
      return res.status(503).json({ status: 'degraded', database: 'error', service: 'CampusConnect CCMS API' });
    }
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/students', studentsRoutes);
  app.use('/api/admissions', admissionsRoutes);
  app.use('/api/staff', staffRoutes);
  app.use('/api/academics', academicsRoutes);
  app.use('/api/attendance', attendanceRoutes);
  app.use('/api/timetable', timetableRoutes);
  app.use('/api/assignments', assignmentsRoutes);
  app.use('/api/fees', feesRoutes);
  app.use('/api/exams', examsRoutes);
  app.use('/api/library', libraryRoutes);
  app.use('/api/hostel', hostelRoutes);
  app.use('/api/transport', transportRoutes);
  app.use('/api/sports', sportsRoutes);
  app.use('/api/placements', placementsRoutes);
  app.use('/api/events', eventsRoutes);
  app.use('/api/payroll', payrollRoutes);
  app.use('/api/certificates', certificatesRoutes);
  app.use('/api/reports', reportsRoutes);
  app.use('/api/settings', settingsRoutes);
  app.use('/api/uploads', uploadsRoutes);
  app.use('/api/procurement', procurementRoutes);
  app.use('/api/recruitment', recruitmentRoutes);
  app.use('/api/audit-logs', auditRoutes);
  app.use('/api/deans', deansRoutes);

  app.use((err, _req, res, _next) => {
    console.error('[error]', err.message);
    const status = err.status || 500;
    const message = status >= 500 && env.nodeEnv === 'production'
      ? 'Internal server error'
      : (err.message || 'Internal server error');
    res.status(status).json({ error: message });
  });

  return app;
}
