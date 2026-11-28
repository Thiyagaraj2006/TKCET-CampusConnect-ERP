import { env } from '../config/env.js';

/** Parses a positive integer ID or returns null when invalid. */
export function parsePositiveInt(value) {
  if (value === undefined || value === null || value === '') return null;
  const num = Number(value);
  return Number.isInteger(num) && num > 0 ? num : null;
}

/** Validates a finite non-negative number; returns null when invalid. */
export function parseNonNegativeNumber(value) {
  if (value === undefined || value === null || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

/** Ensures required fields exist and are non-empty strings/values. */
export function findMissingFields(body = {}, requiredFields = []) {
  for (const field of requiredFields) {
    const val = body[field];
    if (val === undefined || val === null || (typeof val === 'string' && val.trim() === '')) {
      return field;
    }
  }
  return null;
}

/** Returns a safe client error message without leaking raw SQLite schema details in production. */
export function safeClientError(err, fallback = 'Invalid request data') {
  if (env.nodeEnv === 'production') {
    return fallback;
  }
  return err?.message || fallback;
}

/** Normalizes page/limit pagination parameters and computes offset + helper metadata. */
export function parsePagination(query = {}, { defaultLimit = 25, maxLimit = 250 } = {}) {
  const page = Math.max(1, parsePositiveInt(query.page) || 1);
  const rawLimit = parsePositiveInt(query.limit);
  const limit = Math.min(maxLimit, Math.max(1, rawLimit || defaultLimit));
  const offset = (page - 1) * limit;
  return { page, limit, offset };
}
