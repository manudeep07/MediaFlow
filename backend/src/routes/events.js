/**
 * SSE Routes
 * GET /api/events        — subscribe to the caller's own job events (owner:<ownerId>)
 * GET /api/events/:jobId — subscribe to a specific job's events (owner-verified)
 */
import { Router } from 'express';
import {
  addSseClient,
  removeSseClient,
  getOwnerSseCount,
} from '../services/sseManager.js';
import { getJobForOwner, toPublicJob } from '../services/jobManager.js';
import { requireExistingSession } from '../middleware/session.js';
import { validateUuidParam } from '../middleware/validateUuid.js';
import { getEnv } from '../config/env.js';
import { logger } from '../middleware/logger.js';

export const eventsRouter = Router();

function enforceSseLimit(req, res) {
  const env = getEnv();
  if (getOwnerSseCount(req.ownerId) >= env.MAX_SSE_PER_USER) {
    res.status(429).json({
      success: false,
      error: {
        code: 'SSE_LIMIT',
        message: 'Too many open event stream connections for this session.',
      },
    });
    return false;
  }
  return true;
}

function setupSseConnection(channel, req, res) {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  res.write(`event: connected\ndata: ${JSON.stringify({ channel, time: Date.now() })}\n\n`);

  addSseClient(channel, res, req.ownerId);

  const heartbeat = setInterval(() => {
    try {
      res.write(': heartbeat\n\n');
    } catch (e) {
      clearInterval(heartbeat);
    }
  }, 20_000);

  req.on('close', () => {
    clearInterval(heartbeat);
    removeSseClient(channel, res, req.ownerId);
    logger.debug({ channel }, 'SSE client closed connection');
  });
}

eventsRouter.get('/events', requireExistingSession, (req, res) => {
  if (!enforceSseLimit(req, res)) return;
  setupSseConnection(`owner:${req.ownerId}`, req, res);
});

eventsRouter.get('/events/:jobId', requireExistingSession, validateUuidParam('jobId'), (req, res) => {
  const { jobId } = req.params;

  const job = getJobForOwner(jobId, req.ownerId);
  if (!job) {
    return res.status(404).json({
      success: false,
      error: { code: 'JOB_NOT_FOUND', message: `Job ${jobId} not found` },
    });
  }

  if (!enforceSseLimit(req, res)) return;

  const terminalStates = ['completed', 'completed_with_errors', 'failed', 'cancelled'];
  if (terminalStates.includes(job.state)) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.flushHeaders();
    const eventType =
      job.state === 'completed' || job.state === 'completed_with_errors'
        ? 'job:completed'
        : job.state === 'cancelled'
        ? 'job:cancelled'
        : 'job:failed';
    res.write(`event: ${eventType}\ndata: ${JSON.stringify(toPublicJob(job))}\n\n`);
    res.end();
    return;
  }

  setupSseConnection(jobId, req, res);
});
