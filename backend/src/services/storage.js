import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { env } from '../config/env.js';

function hmacSha256(key, msg) {
  return crypto.createHmac('sha256', key).update(msg).digest();
}

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

/**
 * Generates AWS Signature Version 4 headers for S3 / MinIO compatible object storage.
 */
export function buildS3SignedHeaders({ method, urlStr, body = '', contentType = 'application/octet-stream', accessKey, secretKey, region = 'us-east-1', dateNow = new Date() }) {
  const url = new URL(urlStr);
  const amzDate = dateNow.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const shortDate = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(body || '');
  const canonicalHeaders = `host:${url.host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
  const canonicalRequest = [method.toUpperCase(), url.pathname, url.search.replace(/^\?/, ''), canonicalHeaders, signedHeaders, payloadHash].join('\n');

  const scope = `${shortDate}/${region}/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join('\n');

  const kDate = hmacSha256(`AWS4${secretKey}`, shortDate);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, 's3');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  return {
    Authorization: `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    'x-amz-date': amzDate,
    'x-amz-content-sha256': payloadHash,
    ...(body ? { 'Content-Type': contentType } : {}),
  };
}

export function getStorageConfig() {
  return {
    driver: process.env.STORAGE_DRIVER === 's3' ? 's3' : 'local',
    s3Endpoint: process.env.S3_ENDPOINT || 'http://minio:9000',
    s3Bucket: process.env.S3_BUCKET || 'campusconnect-uploads',
    s3Region: process.env.S3_REGION || 'us-east-1',
    s3AccessKey: process.env.S3_ACCESS_KEY || '',
    s3SecretKey: process.env.S3_SECRET_KEY || '',
  };
}

/** Uploads a file buffer/path to the active storage driver (`local` disk or `s3` object store). */
export async function putObject({ key, localPath, contentType = 'application/octet-stream' }) {
  const cfg = getStorageConfig();
  if (cfg.driver !== 's3' || !cfg.s3AccessKey || !cfg.s3SecretKey) {
    return { driver: 'local', key, localPath };
  }
  const buffer = fs.readFileSync(localPath);
  const urlStr = `${cfg.s3Endpoint.replace(/\/$/, '')}/${cfg.s3Bucket}/${key.replace(/^\/+/, '')}`;
  const headers = buildS3SignedHeaders({
    method: 'PUT',
    urlStr,
    body: buffer,
    contentType,
    accessKey: cfg.s3AccessKey,
    secretKey: cfg.s3SecretKey,
    region: cfg.s3Region,
  });
  const resp = await fetch(urlStr, { method: 'PUT', headers, body: buffer });
  if (!resp.ok) {
    throw new Error(`Object storage upload failed (${resp.status})`);
  }
  try { fs.unlinkSync(localPath); } catch {}
  return { driver: 's3', key, urlStr };
}

/** Streams an object cleanly from `s3` or resolves its verified local path. */
export async function fetchS3ObjectBuffer(key) {
  const cfg = getStorageConfig();
  const urlStr = `${cfg.s3Endpoint.replace(/\/$/, '')}/${cfg.s3Bucket}/${key.replace(/^\/+/, '')}`;
  const headers = buildS3SignedHeaders({
    method: 'GET',
    urlStr,
    accessKey: cfg.s3AccessKey,
    secretKey: cfg.s3SecretKey,
    region: cfg.s3Region,
  });
  const resp = await fetch(urlStr, { method: 'GET', headers });
  if (!resp.ok) return null;
  return Buffer.from(await resp.arrayBuffer());
}

export function resolveSafeLocalUpload(relPath) {
  const resolved = path.resolve(env.uploadsDir, relPath.replace(/^\/+/, ''));
  const rootWithSep = env.uploadsDir.endsWith(path.sep) ? env.uploadsDir : `${env.uploadsDir}${path.sep}`;
  if (!resolved.startsWith(rootWithSep) || !fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
    return null;
  }
  return resolved;
}
