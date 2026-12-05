import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { getDatabase } from '../database/index.js';
import { getEnv } from '../config/env.js';
import { logger } from '../middleware/logger.js';
import {
  getStorageRoot,
  getJobDirectory,
  getDirectorySize,
  getStorageUsage,
  invalidateStorageUsageCache,
} from './storageService.js';

let cleanupTimer = null;

const ACTIVE_STATES = new Set(['queued', 'inspecting', 'downloading', 'processing', 'zipping']);

function markJobExpired(db, jobId) {
  db.prepare(
    `UPDATE jobs
     SET state = 'expired',
         output_path = NULL,
         output_filename = NULL,
         archive_path = NULL,
         updated_at = (datetime('now'))
     WHERE id = ?`
  ).run(jobId);

  db.prepare(
    `UPDATE playlist_items
     SET output_path = NULL,
         updated_at = (datetime('now'))
     WHERE job_id = ?`
  ).run(jobId);
}

async function removeDirectoryAndMeasure(dirPath) {
  if (!fsSync.existsSync(dirPath)) {
    return 0;
  }
  const dirSize = await getDirectorySize(dirPath);
  await fs.rm(dirPath, { recursive: true, force: true });
  return dirSize;
}

export async function runCleanup() {
  const env = getEnv();
  const db = getDatabase();
  const storageRoot = getStorageRoot();

  const summary = {
    expiredCount: 0,
    cleanedFailedDirs: 0,
    purgedRecords: 0,
    evictedCount: 0,
    orphansRemoved: 0,
    bytesFreed: 0,
  };

  // a1. Expire completed / completed_with_errors jobs older than FILE_TTL_HOURS
  const fileTtlModifier = `-${env.FILE_TTL_HOURS} hours`;
  const expiredCandidates = db
    .prepare(
      `SELECT id, state FROM jobs
       WHERE state IN ('completed', 'completed_with_errors')
         AND datetime(COALESCE(NULLIF(completed_at, ''), updated_at)) <= datetime('now', ?)`
    )
    .all(fileTtlModifier);

  for (const job of expiredCandidates) {
    try {
      const freed = await removeDirectoryAndMeasure(getJobDirectory(job.id));
      summary.bytesFreed += freed;
      markJobExpired(db, job.id);
      summary.expiredCount += 1;
    } catch (err) {
      logger.warn({ jobId: job.id, err: err.message }, 'Cleanup: failed to expire completed job');
    }
  }

  // a2. Delete directories for failed/cancelled jobs older than 1 hour (keep state)
  const failedCandidates = db
    .prepare(
      `SELECT id FROM jobs
       WHERE state IN ('failed', 'cancelled')
         AND datetime(updated_at) <= datetime('now', '-1 hour')`
    )
    .all();

  for (const job of failedCandidates) {
    try {
      const jobDir = getJobDirectory(job.id);
      if (fsSync.existsSync(jobDir)) {
        const freed = await removeDirectoryAndMeasure(jobDir);
        summary.bytesFreed += freed;
        summary.cleanedFailedDirs += 1;
      }
    } catch (err) {
      logger.warn({ jobId: job.id, err: err.message }, 'Cleanup: failed to remove failed/cancelled job dir');
    }
  }

  // b. Purge old job records (playlist_items cascade via FK)
  const recordTtlModifier = `-${env.JOB_RECORD_TTL_DAYS} days`;
  const purgeCandidates = db
    .prepare(
      `SELECT id FROM jobs
       WHERE state IN ('expired', 'failed', 'cancelled')
         AND datetime(updated_at) <= datetime('now', ?)`
    )
    .all(recordTtlModifier);

  for (const job of purgeCandidates) {
    try {
      const freed = await removeDirectoryAndMeasure(getJobDirectory(job.id));
      summary.bytesFreed += freed;
      db.prepare('DELETE FROM jobs WHERE id = ?').run(job.id);
      summary.purgedRecords += 1;
    } catch (err) {
      logger.warn({ jobId: job.id, err: err.message }, 'Cleanup: failed to purge old job record');
    }
  }

  // c. Storage cap eviction: if usage > MAX_STORAGE_GB, evict oldest terminal jobs until < 90%
  const maxBytes = env.MAX_STORAGE_GB * 1024 * 1024 * 1024;
  const targetBytes = maxBytes * 0.9;
  invalidateStorageUsageCache();
  let currentUsage = await getStorageUsage({ bypassCache: true });

  if (currentUsage > maxBytes) {
    const terminalJobs = db
      .prepare(
        `SELECT id, state FROM jobs
         WHERE state IN ('completed', 'completed_with_errors', 'failed', 'cancelled')
         ORDER BY datetime(COALESCE(NULLIF(completed_at, ''), updated_at, created_at)) ASC`
      )
      .all();

    for (const job of terminalJobs) {
      if (currentUsage < targetBytes) break;
      if (ACTIVE_STATES.has(job.state)) continue;

      try {
        const freed = await removeDirectoryAndMeasure(getJobDirectory(job.id));
        if (freed > 0) {
          summary.bytesFreed += freed;
          currentUsage = Math.max(0, currentUsage - freed);
        }

        if (job.state === 'completed' || job.state === 'completed_with_errors') {
          markJobExpired(db, job.id);
          summary.evictedCount += 1;
        }
      } catch (err) {
        logger.warn({ jobId: job.id, err: err.message }, 'Cleanup: failed to evict terminal job under cap');
      }
    }
  }

  // d. Orphan directory removal (no job row + mtime older than 1 hour)
  try {
    const existingRows = db.prepare('SELECT id FROM jobs').all();
    const knownIds = new Set(existingRows.map((r) => r.id));
    const entries = await fs.readdir(storageRoot, { withFileTypes: true });
    const oneHourMs = 60 * 60 * 1000;
    const now = Date.now();

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (knownIds.has(entry.name)) continue;

      const fullPath = path.join(storageRoot, entry.name);
      try {
        const stat = await fs.stat(fullPath);
        if (now - stat.mtimeMs > oneHourMs) {
          const freed = await removeDirectoryAndMeasure(fullPath);
          summary.bytesFreed += freed;
          summary.orphansRemoved += 1;
        }
      } catch (err) {
        logger.warn({ dir: fullPath, err: err.message }, 'Cleanup: failed to remove orphan directory');
      }
    }
  } catch (err) {
    logger.warn({ err: err.message }, 'Cleanup: failed to scan storage root for orphans');
  }

  invalidateStorageUsageCache();
  logger.info(summary, 'Storage cleanup completed');
  return summary;
}

export function stopCleanupScheduler() {
  if (cleanupTimer !== null) {
    clearInterval(cleanupTimer);
    cleanupTimer = null;
  }
}

export function startCleanupScheduler() {
  stopCleanupScheduler();
  const env = getEnv();
  const intervalMs = env.CLEANUP_INTERVAL_MINUTES * 60 * 1000;

  runCleanup().catch((err) => {
    logger.error({ err: err.message }, 'Initial storage cleanup failed');
  });

  cleanupTimer = setInterval(() => {
    runCleanup().catch((err) => {
      logger.error({ err: err.message }, 'Scheduled storage cleanup failed');
    });
  }, intervalMs);

  cleanupTimer.unref();
  return stopCleanupScheduler;
}
