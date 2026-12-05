import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

vi.mock('../../src/services/storageService.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    getStorageUsage: vi.fn(async () => 0),
  };
});

import { createApp } from '../../src/app.js';
import { initDatabase, closeDatabase } from '../../src/database/index.js';
import { resetEnvCache } from '../../src/config/env.js';
import { getStorageUsage } from '../../src/services/storageService.js';
import { buildVideoDownloadArgs } from '../../src/adapters/ytdlpAdapter.js';
import { enforceMaxFileSize } from '../../src/services/jobManager.js';

describe('Admission Limits & Max File Size', () => {
  let dbPath;
  const savedEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    resetEnvCache();
    dbPath = path.join(os.tmpdir(), `mf-admit-${Date.now()}-${Math.random()}.db`);
    initDatabase(dbPath);
  });

  afterEach(() => {
    closeDatabase();
    process.env = { ...savedEnv };
    resetEnvCache();
    try {
      if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
    } catch (_) {}
  });

  it('returns 503 STORAGE_FULL when cached storage usage meets or exceeds MAX_STORAGE_GB', async () => {
    process.env.MAX_STORAGE_GB = '1';
    resetEnvCache();

    getStorageUsage.mockResolvedValueOnce(1 * 1024 * 1024 * 1024);

    const app = createApp();
    const res = await request(app).post('/api/downloads').send({
      url: 'https://archive.org/details/over_quota',
      type: 'audio',
      scope: 'single',
      format: 'mp3',
      quality: '320',
      authorized: true,
    });

    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('STORAGE_FULL');
  });

  it('includes --max-filesize <N>M in yt-dlp video download arguments', () => {
    const args = buildVideoDownloadArgs('https://archive.org/details/v', '/tmp/raw.%(ext)s', {
      quality: '720p',
      ffmpegPath: 'ffmpeg',
      maxFileSizeMb: 512,
    });

    const idx = args.indexOf('--max-filesize');
    expect(idx).toBeGreaterThan(-1);
    expect(args[idx + 1]).toBe('512M');
  });

  it('deletes oversized output and throws File exceeds the size limit in enforceMaxFileSize', async () => {
    process.env.MAX_FILE_SIZE_MB = '1';
    resetEnvCache();

    const tempOut = path.join(os.tmpdir(), `mf-oversize-${Date.now()}.mp3`);
    fs.writeFileSync(tempOut, 'oversized-placeholder');

    await expect(enforceMaxFileSize(2 * 1024 * 1024, tempOut)).rejects.toThrow(
      'File exceeds the size limit'
    );
    expect(fs.existsSync(tempOut)).toBe(false);
  });
});
