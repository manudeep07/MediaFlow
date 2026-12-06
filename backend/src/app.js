import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { getEnv } from './config/env.js';
import { httpLogger } from './middleware/logger.js';
import { sessionMiddleware } from './middleware/session.js';
import { errorHandler } from './middleware/errorHandler.js';
import { healthRouter } from './routes/health.js';
import { mediaRouter } from './routes/media.js';
import { downloadsRouter } from './routes/downloads.js';
import { eventsRouter } from './routes/events.js';


export function createApp() {
  const env = getEnv();
  const app = express();

  if (env.TRUST_PROXY > 0) {
    app.set('trust proxy', env.TRUST_PROXY);
  }

  // Security Headers
  app.use(
    helmet({
      contentSecurityPolicy: false, // Vite development compatibility
      crossOriginEmbedderPolicy: false,
    })
  );

  // Local CORS
  app.use(
    cors({
      origin: [env.FRONTEND_ORIGIN, 'http://localhost:5173', 'http://127.0.0.1:5173'],
      credentials: true,
    })
  );

  // HTTP Request Logging
  app.use(httpLogger);

  // Request body parsing
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));

  // SSE routes are exempt from rate limiting (requireExistingSession runs per-route)
  app.use('/api', eventsRouter);

  // Rate Limiting
  const limiter = rateLimit({
    windowMs: 60 * 1000,
    max: 200,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many requests, please try again shortly.',
      },
    },
  });
  app.use('/api', limiter);

  // Health route does not issue session cookies
  app.use('/api', healthRouter);

  // Anonymous per-browser session cookie
  app.use('/api', sessionMiddleware);

  // Routes
  app.use('/api', mediaRouter);
  app.use('/api', downloadsRouter);


  // 404 handler
  app.use((req, res) => {
    res.status(404).json({
      success: false,
      error: {
        code: 'NOT_FOUND',
        message: `Endpoint ${req.method} ${req.originalUrl} not found`,
      },
    });
  });

  // Centralized Error Handler
  app.use(errorHandler);

  return app;
}
