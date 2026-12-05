import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { ssrfMiddleware } from '../middleware/ssrf.js';
import { inspectMediaHandler } from '../controllers/mediaController.js';

export const mediaRouter = Router();

const inspectRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many inspection requests, please try again shortly.',
    },
  },
});

mediaRouter.post('/media/inspect', inspectRateLimiter, ssrfMiddleware, inspectMediaHandler);
