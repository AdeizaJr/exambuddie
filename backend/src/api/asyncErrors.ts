// Express 4 ignores the promise an async handler returns. If it rejects, nothing catches
// it, and Node shuts the whole process down (bot, API and crons together). These helpers
// send every such failure to one error handler instead, so only that request fails.
import { Request, Response, NextFunction, RequestHandler } from 'express';
import multer from 'multer';

const ROUTE_METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

function wrap(handler: unknown): unknown {
  // Leaves paths alone, and 4-argument error handlers (Express tells them apart by length)
  if (typeof handler !== 'function' || handler.length > 3) return handler;
  return (req: Request, res: Response, next: NextFunction) => {
    // The inner function turns a synchronous throw into a rejection too
    Promise.resolve()
      .then(() => (handler as RequestHandler)(req, res, next))
      .catch(next);
  };
}

// Call on an app or router BEFORE its routes are defined: every handler and middleware
// passed to get/post/put/patch/delete after this is covered, including future routes.
export function catchAsyncErrors<T extends object>(target: T): T {
  const routes = target as Record<string, any>;
  for (const method of ROUTE_METHODS) {
    const original = routes[method].bind(target);
    routes[method] = (...args: unknown[]) =>
      original(...args.map((a) => (Array.isArray(a) ? a.map(wrap) : wrap(a))));
  }
  return target;
}

// Postgres class 22 ("data exception") means the value sent was unusable: text where a
// number belongs, a NUL character, a number out of range, text too long for its column.
function statusFor(err: any): number {
  const status = err?.status ?? err?.statusCode;
  if (Number.isInteger(status) && status >= 400 && status < 500) return status;
  if (err instanceof multer.MulterError) return 400;
  if (typeof err?.code === 'string' && /^22[0-9A-Z]{3}$/.test(err.code)) return 400;
  return 500;
}

// Register after all routes. Details go to the log only, never back to the caller. Logs
// the stack rather than the error object: Axios errors carry request headers, which
// include the Paystack secret key.
export function apiErrorHandler(err: any, req: Request, res: Response, next: NextFunction): void {
  const status = statusFor(err);
  if (status >= 500) console.error(`[API] ${req.method} ${req.path} failed:`, err?.stack || String(err));
  else console.warn(`[API] ${req.method} ${req.path} rejected (${status}): ${err?.message}`);

  if (res.headersSent) {
    next(err); // already replying, so let Express close the connection
    return;
  }
  res.status(status).json({ error: status >= 500 ? 'Something went wrong. Please try again.' : 'Invalid request' });
}
