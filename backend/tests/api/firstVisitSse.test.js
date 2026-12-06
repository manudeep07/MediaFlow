import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import http from 'node:http';
import request from 'supertest';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { createApp } from '../../src/app.js';
import { initDatabase, closeDatabase } from '../../src/database/index.js';
import { resetEnvCache } from '../../src/config/env.js';
import { updateJob } from '../../src/services/jobManager.js';
import { setWorkerRunner, resetQueueForTests } from '../../src/services/jobQueue.js';

function openSseStream(port, urlPath, cookie) {
  return new Promise((resolve, reject) => {
    const req = http.get(
      {
        host: '127.0.0.1',
        port,
        path: urlPath,
        headers: cookie ? { Cookie: cookie } : {},
      },
      (res) => {
        let buffer = '';
        const events = [];
        let connected = false;

        res.on('data', (chunk) => {
          buffer += chunk.toString();
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';
          for (const frame of frames) {
            if (!frame.trim() || frame.startsWith(':')) continue;
            events.push(frame);
            if (!connected && frame.includes('event: connected')) {
              connected = true;
              resolve({ req, res, events });
            }
          }
        });
      }
    );
    req.on('error', reject);
  });
}

describe('First-visit Session Cookie & Live SSE Flow', () => {
  let app;
  let dbPath;
  const savedEnv = { ...process.env };

  beforeEach(() => {
    resetEnvCache();
    resetQueueForTests();
    dbPath = path.join(os.tmpdir(), `mf-first-visit-${Date.now()}-${Math.random()}.db`);
    initDatabase(dbPath);
    app = createApp();
  });

  afterEach(() => {
    resetQueueForTests();
    closeDatabase();
    process.env = { ...savedEnv };
    resetEnvCache();
    try {
      if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
    } catch (_) {}
  });

  it('returns 401 NO_SESSION and no Set-Cookie when GET /api/events has no valid session cookie', async () => {
    const res = await request(app).get('/api/events');
    expect(res.status).toBe(401);
    expect(res.body).toEqual({
      success: false,
      error: {
        code: 'NO_SESSION',
        message: 'Session not established yet',
      },
    });
    expect(res.headers['set-cookie']).toBeUndefined();

    const perJobRes = await request(app).get(
      '/api/events/00000000-0000-0000-0000-000000000000'
    );
    expect(perJobRes.status).toBe(401);
    expect(perJobRes.body.error.code).toBe('NO_SESSION');
    expect(perJobRes.headers['set-cookie']).toBeUndefined();
  });

  it('returns no Set-Cookie header on GET /api/health', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.headers['set-cookie']).toBeUndefined();
  }, 15000);

  it('delivers live job:progress and job:completed events to the session established via GET /api/downloads without leaking to another session', async () => {
    let resolveWorker;
    const workerStarted = new Promise((resolve) => {
      setWorkerRunner(async (job) => {
        resolve();
        updateJob(job.id, { state: 'downloading', progress_percent: 45 });
        await new Promise((r) => {
          resolveWorker = r;
        });
        updateJob(job.id, {
          state: 'completed',
          progress_percent: 100,
          output_filename: 'live.mp3',
        });
      });
    });

    // 1. First visit: GET /api/downloads for User A and User B to obtain their mf_sid cookies
    const initA = await request(app).get('/api/downloads');
    expect(initA.status).toBe(200);
    const cookieA = initA.headers['set-cookie'][0].split(';')[0];
    expect(cookieA).toMatch(/^mf_sid=[a-f0-9]{32}$/);

    const initB = await request(app).get('/api/downloads');
    expect(initB.status).toBe(200);
    const cookieB = initB.headers['set-cookie'][0].split(';')[0];
    expect(cookieB).toMatch(/^mf_sid=[a-f0-9]{32}$/);
    expect(cookieB).not.toBe(cookieA);

    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const { port } = server.address();

    const openStreams = [];
    try {
      // 2. Open /api/events with those cookies
      const streamA = await openSseStream(port, '/api/events', cookieA);
      const streamB = await openSseStream(port, '/api/events', cookieB);
      openStreams.push(streamA, streamB);

      // 3. Create a job as User A
      const createRes = await request(app)
        .post('/api/downloads')
        .set('Cookie', cookieA)
        .send({
          url: 'https://archive.org/details/first_visit_live',
          type: 'audio',
          scope: 'single',
          format: 'mp3',
          quality: '320',
          authorized: true,
          title: 'First Visit Live Track',
        });

      expect(createRes.status).toBe(201);
      const jobId = createRes.body.data.id;

      await workerStarted;
      resolveWorker();
      await new Promise((r) => setTimeout(r, 50));

      const aFrames = streamA.events.join('\n');
      const bFrames = streamB.events.join('\n');

      expect(aFrames).toContain('event: job:progress');
      expect(aFrames).toContain('event: job:completed');
      expect(aFrames).toContain(jobId);
      expect(aFrames).toContain('"progress_percent":45');
      expect(aFrames).toContain('"progress_percent":100');

      expect(bFrames).not.toContain(jobId);
      expect(bFrames).not.toContain('job:progress');
      expect(bFrames).not.toContain('job:completed');
    } finally {
      for (const s of openStreams) {
        s.req.destroy();
        s.res.destroy();
      }
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
