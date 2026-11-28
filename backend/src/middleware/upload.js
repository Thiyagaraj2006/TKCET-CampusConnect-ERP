import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { env } from '../config/env.js';

fs.mkdirSync(env.uploadsDir, { recursive: true });

export const ALLOWED_UPLOAD_FOLDERS = new Set([
  'photos', 'assignments', 'resumes', 'admissions', 'general',
]);

const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const DOC_EXTENSIONS = new Set([
  '.jpg', '.jpeg', '.png', '.webp', '.pdf', '.doc', '.docx', '.txt', '.zip',
]);
const DOC_MIMES = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'application/zip',
  'application/x-zip-compressed',
]);

const storage = multer.diskStorage({
  destination: (req, _file, cb) => {
    const folder = String(req.params.folder || 'general').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!ALLOWED_UPLOAD_FOLDERS.has(folder)) {
      return cb(new Error('Invalid upload folder'));
    }
    const dest = path.join(env.uploadsDir, folder);
    fs.mkdirSync(dest, { recursive: true });
    cb(null, dest);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const base = path.basename(file.originalname, ext).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40) || 'file';
    cb(null, `${Date.now()}_${base}${ext}`);
  },
});

export const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const folder = String(req.params.folder || 'general').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!ALLOWED_UPLOAD_FOLDERS.has(folder)) {
      return cb(new Error('Invalid upload folder'));
    }
    const ext = path.extname(file.originalname).toLowerCase();
    const mime = String(file.mimetype || '').toLowerCase();

    if (folder === 'photos') {
      if (!IMAGE_EXTENSIONS.has(ext) || !IMAGE_MIMES.has(mime)) {
        return cb(new Error('Only JPG, PNG, or WEBP images are allowed in photos'));
      }
      return cb(null, true);
    }

    if (!DOC_EXTENSIONS.has(ext) || !DOC_MIMES.has(mime)) {
      return cb(new Error(`Unsupported file type: ${ext}`));
    }
    cb(null, true);
  },
});

const MAGIC_BYTES = {
  '.jpg': (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  '.jpeg': (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  '.png': (b) => b.length >= 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  '.webp': (b) => b.length >= 12 && b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP',
  '.pdf': (b) => b.length >= 5 && b.subarray(0, 5).toString('ascii') === '%PDF-',
  '.zip': (b) => b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && (b[2] === 0x03 || b[2] === 0x05),
  '.docx': (b) => b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && (b[2] === 0x03 || b[2] === 0x05),
  '.doc': (b) => b.length >= 4 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0,
};

/** Inspects uploaded file header bytes to reject MIME/extension spoofing. */
export function verifyFileMagicBytes(filePath, originalName = '') {
  const ext = path.extname(originalName).toLowerCase();
  const checker = MAGIC_BYTES[ext];
  if (!checker) return ext === '.txt';
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(16);
    const readBytes = fs.readSync(fd, buf, 0, 16, 0);
    return checker(buf.subarray(0, readBytes));
  } finally {
    fs.closeSync(fd);
  }
}
