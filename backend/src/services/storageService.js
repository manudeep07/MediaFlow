import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { getEnv } from '../config/env.js';
import { logger } from '../middleware/logger.js';

const STORAGE_CACHE_TTL_MS = 30_000;
let cachedUsage = { value: null, expiresAt: 0 };

export function invalidateStorageUsageCache() {
  cachedUsage = { value: null, expiresAt: 0 };
}

export function getStorageRoot() {
  const env = getEnv();
  const dir = path.resolve(env.STORAGE_DIR);
  if (!fsSync.existsSync(dir)) {
    fsSync.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

export async function createJobDirectory(jobId) {
  const root = getStorageRoot();
  const jobDir = path.join(root, jobId);
  await fs.mkdir(jobDir, { recursive: true });
  return jobDir;
}

export function getJobDirectory(jobId) {
  const root = getStorageRoot();
  return path.join(root, jobId);
}

export async function cleanupJobDirectory(jobId) {
  const jobDir = getJobDirectory(jobId);
  try {
    if (fsSync.existsSync(jobDir)) {
      await fs.rm(jobDir, { recursive: true, force: true });
      invalidateStorageUsageCache();
      logger.info({ jobId, jobDir }, 'Cleaned up job storage directory');
    }
  } catch (err) {
    logger.warn({ jobId, err: err.message }, 'Failed to remove job storage directory');
  }
}

export async function getDirectorySize(dir) {
  let totalBytes = 0;

  async function calculateDirSize(currentDir) {
    try {
      const entries = await fs.readdir(currentDir, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(currentDir, entry.name);
        if (entry.isDirectory()) {
          await calculateDirSize(fullPath);
        } else if (entry.isFile()) {
          const stat = await fs.stat(fullPath);
          totalBytes += stat.size;
        }
      }
    } catch (e) {
      // Ignore unreadable entries
    }
  }

  await calculateDirSize(dir);
  return totalBytes;
}

export async function getStorageUsage({ bypassCache = false } = {}) {
  const now = Date.now();
  if (!bypassCache && cachedUsage.value !== null && now < cachedUsage.expiresAt) {
    return cachedUsage.value;
  }

  const root = getStorageRoot();
  const totalBytes = await getDirectorySize(root);
  cachedUsage = {
    value: totalBytes,
    expiresAt: Date.now() + STORAGE_CACHE_TTL_MS,
  };
  return totalBytes;
}
