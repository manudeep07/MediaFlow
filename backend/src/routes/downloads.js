import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { ssrfMiddleware } from '../middleware/ssrf.js';
import { validateUuidParam } from '../middleware/validateUuid.js';
import {
  createDownloadHandler,
  listDownloadsHandler,
  getDownloadStatusHandler,
  downloadFileHandler,
  deleteDownloadHandler,
  getPlaylistItemsHandler,
  downloadArchiveHandler,
  cancelDownloadHandler,
  retryDownloadHandler,
} from '../controllers/downloadsController.js';

export const downloadsRouter = Router();

const createDownloadLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many download requests, please try again shortly.',
    },
  },
});

const validateId = validateUuidParam('id');

downloadsRouter.post('/downloads', createDownloadLimiter, ssrfMiddleware, createDownloadHandler);
downloadsRouter.get('/downloads', listDownloadsHandler);
downloadsRouter.get('/downloads/:id', validateId, getDownloadStatusHandler);
downloadsRouter.get('/downloads/:id/file', validateId, downloadFileHandler);
downloadsRouter.get('/downloads/:id/items', validateId, getPlaylistItemsHandler);
downloadsRouter.get('/downloads/:id/archive', validateId, downloadArchiveHandler);
downloadsRouter.post('/downloads/:id/cancel', validateId, cancelDownloadHandler);
downloadsRouter.post('/downloads/:id/retry', validateId, retryDownloadHandler);
downloadsRouter.delete('/downloads/:id', validateId, deleteDownloadHandler);
