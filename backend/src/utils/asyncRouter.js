import express from 'express';

/** Wraps an Express route handler so rejected async promises forward to Express error middleware. */
export function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

/** Creates an Express Router where all HTTP handlers automatically forward async errors to next(). */
export function createAsyncRouter() {
  const router = express.Router();
  for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
    const orig = router[method].bind(router);
    router[method] = (routePath, ...handlers) => {
      const wrapped = handlers.map((h) => (typeof h === 'function' ? asyncHandler(h) : h));
      return orig(routePath, ...wrapped);
    };
  }
  return router;
}
