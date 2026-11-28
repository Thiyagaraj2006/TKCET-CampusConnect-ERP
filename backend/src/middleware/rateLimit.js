import { env } from '../config/env.js';

/**
 * Lightweight in-memory sliding-window rate limiter to protect auth and public endpoints.
 * Disabled in `test` mode unless `enableInTest` is true so deterministic test runs do not flake.
 */
export function createRateLimiter({ windowMs = 15 * 60 * 1000, max = 30, message = 'Too many requests. Please try again later.', enableInTest = false } = {}) {
  const hits = new Map();

  return (req, res, next) => {
    if (env.nodeEnv === 'test' && !enableInTest) return next();

    const now = Date.now();
    const key = req.ip || req.socket?.remoteAddress || 'unknown';
    const entry = hits.get(key);

    if (!entry || now > entry.resetAt) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      // Periodic prune to bound map growth
      if (hits.size > 2000) {
        for (const [k, v] of hits.entries()) {
          if (now > v.resetAt) hits.delete(k);
        }
      }
      return next();
    }

    entry.count += 1;
    if (entry.count > max) {
      const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({ error: message });
    }

    next();
  };
}
