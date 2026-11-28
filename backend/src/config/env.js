import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const nodeEnv = process.env.NODE_ENV || 'development';
const rawJwtSecret = process.env.JWT_SECRET;

if (nodeEnv === 'production' && (!rawJwtSecret || rawJwtSecret.length < 32 || rawJwtSecret.includes('change_this'))) {
  throw new Error('FATAL: JWT_SECRET environment variable must be set to a strong secret (>= 32 chars) in production.');
}

const corsOriginList = String(process.env.CORS_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const databaseUrl = process.env.DATABASE_URL || '';
const explicitDbClient = (process.env.DB_CLIENT || '').trim().toLowerCase();
const dbClient = explicitDbClient || (databaseUrl.startsWith('postgres') ? 'postgres' : 'sqlite');

export const env = {
  port: Number(process.env.PORT || 5000),
  nodeEnv,
  jwtSecret: rawJwtSecret || 'campusconnect_dev_secret_key_change_in_prod_2026',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '1d',
  corsOrigin: corsOriginList[0] || 'http://localhost:5173',
  corsOrigins: corsOriginList,
  cookieSameSite: (process.env.COOKIE_SAME_SITE || '').trim().toLowerCase() || '',
  dbClient,
  databaseUrl,
  pgSsl: process.env.PG_SSL !== 'false',
  storageDriver: process.env.STORAGE_DRIVER || 'local',
  sqlitePath: path.resolve(__dirname, '../../', process.env.SQLITE_PATH || './data/campusconnect.sqlite'),
  uploadsDir: path.resolve(__dirname, '../../uploads'),
  migrationsDir: path.resolve(__dirname, '../../../database/sqlite/migrations'),
  pgMigrationsDir: path.resolve(__dirname, '../../../database/postgresql'),
};
