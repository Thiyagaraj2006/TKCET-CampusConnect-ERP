import { createAsyncRouter } from '../utils/asyncRouter.js';
import fs from 'fs';
import { ALLOWED_UPLOAD_FOLDERS, upload, verifyFileMagicBytes } from '../middleware/upload.js';
import { authenticate, logAudit } from '../middleware/auth.js';
import { runQuery } from '../db/connection.js';
import { putObject } from '../services/storage.js';

const router = createAsyncRouter();

router.post('/:folder', authenticate, async (req, res) => {
  const folder = String(req.params.folder || 'general').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!ALLOWED_UPLOAD_FOLDERS.has(folder)) {
    return res.status(400).json({ error: 'Unsupported upload category' });
  }
  upload.single('file')(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    if (!verifyFileMagicBytes(req.file.path, req.file.originalname)) {
      try { fs.unlinkSync(req.file.path); } catch {}
      return res.status(400).json({ error: 'Uploaded file signature does not match its declared extension' });
    }

    const storedPath = `${folder}/${req.file.filename}`;
    let storageResult;
    try {
      storageResult = await putObject({
        key: storedPath,
        localPath: req.file.path,
        contentType: req.file.mimetype || 'application/octet-stream',
      });
    } catch (storageErr) {
      try { fs.unlinkSync(req.file.path); } catch {}
      return res.status(502).json({ error: storageErr.message });
    }

    await runQuery(
      `INSERT INTO file_uploads (folder, filename, stored_path, original_name, mime_type, size_bytes, storage_driver, uploaded_by, student_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [folder, req.file.filename, storedPath, req.file.originalname, req.file.mimetype || null, req.file.size, storageResult.driver, req.user.id, req.user.student_id || null]
    );
    await logAudit(req, 'UPLOAD_FILE', 'Uploads', req.file.filename, `Uploaded ${req.file.originalname} to ${folder} (${storageResult.driver})`);
    return res.status(201).json({
      filename: req.file.filename,
      originalName: req.file.originalname,
      size: req.file.size,
      storageDriver: storageResult.driver,
      url: `/uploads/${storedPath}`,
    });
  });
});

export default router;
