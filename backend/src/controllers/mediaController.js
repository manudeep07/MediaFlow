import { z } from 'zod';
import { inspectMedia } from '../adapters/ytdlpAdapter.js';
import { getEnv } from '../config/env.js';
import { logger } from '../middleware/logger.js';

const inspectRequestSchema = z.object({
  url: z.string().url('A valid URL is required'),
});

const INSPECT_CACHE_TTL_MS = 5 * 60 * 1000;
const INSPECT_CACHE_MAX_ENTRIES = 200;

const inspectCache = new Map();
let activeInspections = 0;

export function clearInspectCache() {
  inspectCache.clear();
}

export function getActiveInspectionCount() {
  return activeInspections;
}

function getCachedInspection(url) {
  const entry = inspectCache.get(url);
  if (!entry) return null;

  if (Date.now() >= entry.expiresAt) {
    inspectCache.delete(url);
    return null;
  }

  // Refresh insertion order (LRU)
  inspectCache.delete(url);
  inspectCache.set(url, entry);
  return entry.data;
}

function setCachedInspection(url, data) {
  if (inspectCache.has(url)) {
    inspectCache.delete(url);
  } else if (inspectCache.size >= INSPECT_CACHE_MAX_ENTRIES) {
    const oldestKey = inspectCache.keys().next().value;
    if (oldestKey !== undefined) {
      inspectCache.delete(oldestKey);
    }
  }

  inspectCache.set(url, {
    data,
    expiresAt: Date.now() + INSPECT_CACHE_TTL_MS,
  });
}

export async function inspectMediaHandler(req, res) {
  let counted = false;

  try {
    const parseResult = inspectRequestSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: parseResult.error.errors[0]?.message || 'Invalid request body',
        },
      });
    }

    const { url } = parseResult.data;
    const targetUrl = req.validatedMedia?.url || url;

    const cached = getCachedInspection(targetUrl);
    if (cached) {
      logger.debug({ targetUrl }, 'Serving media inspection from cache');
      return res.status(200).json({
        success: true,
        data: cached,
      });
    }

    const env = getEnv();
    if (activeInspections >= env.MAX_CONCURRENT_INSPECTIONS) {
      return res.status(429).json({
        success: false,
        error: {
          code: 'INSPECT_BUSY',
          message: 'Too many concurrent media inspections in progress. Please try again shortly.',
        },
      });
    }

    activeInspections += 1;
    counted = true;

    logger.info({ targetUrl }, 'Processing media inspection request');
    const mediaInfo = await inspectMedia(targetUrl);
    setCachedInspection(targetUrl, mediaInfo);

    return res.status(200).json({
      success: true,
      data: mediaInfo,
    });
  } catch (err) {
    logger.error({ err }, 'Media inspection handler error');
    return res.status(422).json({
      success: false,
      error: {
        code: 'MEDIA_INSPECTION_FAILED',
        message: err.message || 'Unable to inspect media source',
      },
    });
  } finally {
    if (counted) {
      activeInspections = Math.max(0, activeInspections - 1);
    }
  }
}
