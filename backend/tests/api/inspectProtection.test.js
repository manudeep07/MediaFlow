import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

vi.mock('../../src/adapters/ytdlpAdapter.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    inspectMedia: vi.fn(),
  };
});

import { createApp } from '../../src/app.js';
import { initDatabase, closeDatabase } from '../../src/database/index.js';
import { resetEnvCache } from '../../src/config/env.js';
import { inspectMedia } from '../../src/adapters/ytdlpAdapter.js';
import { clearInspectCache } from '../../src/controllers/mediaController.js';

describe('POST /api/media/inspect protection (cache & concurrency cap)', () => {
  let app;
  let dbPath;
  const savedEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    clearInspectCache();
    resetEnvCache();
    dbPath = path.join(os.tmpdir(), `mf-inspect-prot-${Date.now()}-${Math.random()}.db`);
    initDatabase(dbPath);
    app = createApp();
  });

  afterEach(() => {
    clearInspectCache();
    closeDatabase();
    process.env = { ...savedEnv };
    resetEnvCache();
    try {
      if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
    } catch (_) {}
  });

  it('caches inspect results so a repeated request does not spawn yt-dlp again', async () => {
    inspectMedia.mockResolvedValueOnce({
      isPlaylist: false,
      id: 'sample1',
      title: 'Cached Track',
      webpageUrl: 'https://archive.org/details/cached-track',
    });

    const first = await request(app)
      .post('/api/media/inspect')
      .send({ url: 'https://archive.org/details/cached-track' });

    const second = await request(app)
      .post('/api/media/inspect')
      .send({ url: 'https://archive.org/details/cached-track' });

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body.data.title).toBe('Cached Track');
    expect(inspectMedia).toHaveBeenCalledTimes(1);
  });

  it('returns 429 INSPECT_BUSY when concurrent inspections exceed MAX_CONCURRENT_INSPECTIONS', async () => {
    process.env.MAX_CONCURRENT_INSPECTIONS = '1';
    resetEnvCache();

    let releaseFirst;
    let enterInspect;
    const enteredPromise = new Promise((resolve) => {
      enterInspect = resolve;
    });

    inspectMedia.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseFirst = () =>
            resolve({
              isPlaylist: false,
              id: 'slow1',
              title: 'Slow Track',
            });
          enterInspect();
        })
    );

    const firstReqPromise = new Promise((resolve, reject) => {
      request(app)
        .post('/api/media/inspect')
        .send({ url: 'https://archive.org/details/slow-one' })
        .end((err, res) => (err ? reject(err) : resolve(res)));
    });

    await enteredPromise;

    const busyRes = await request(app)
      .post('/api/media/inspect')
      .send({ url: 'https://archive.org/details/second-one' });

    expect(busyRes.status).toBe(429);
    expect(busyRes.body.success).toBe(false);
    expect(busyRes.body.error.code).toBe('INSPECT_BUSY');

    releaseFirst();
    const firstRes = await firstReqPromise;
    expect(firstRes.status).toBe(200);
  });
});
