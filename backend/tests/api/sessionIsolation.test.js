import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import Database from 'better-sqlite3';
import http from 'node:http';
import request from 'supertest';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

// Mock jobQueue.enqueueJob in this API isolation suite so tests never spawn yt-dlp
vi.mock('../../src/services/jobQueue.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    enqueueJob: vi.fn(),
  };
});

import { createApp } from '../../src/app.js';
import { initDatabase, closeDatabase } from '../../src/database/index.js';
import { createJob, updateJob } from '../../src/services/jobManager.js';
import { resetEnvCache } from '../../src/config/env.js';

function assertNoPrivateFields(obj) {
  expect(obj).toBeDefined();
  expect(obj).not.toHaveProperty('owner_id');
  expect(obj).not.toHaveProperty('output_path');
  expect(obj).not.toHaveProperty('archive_path');
}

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

describe('Session, Isolation, Public Serialization, SSE, and DB Migration', () => {
  let app;
  let tempDbPath;
  const savedEnv = { ...process.env };

  beforeEach(() => {
    resetEnvCache();
    tempDbPath = path.join(os.tmpdir(), `mf-iso-${Date.now()}-${Math.random()}.db`);
    initDatabase(tempDbPath);
    app = createApp();
  });

  afterEach(() => {
    closeDatabase();
    process.env = { ...savedEnv };
    resetEnvCache();
    try {
      if (fs.existsSync(tempDbPath)) fs.unlinkSync(tempDbPath);
    } catch (_) {}
  });

  describe('Session cookie middleware', () => {
    it('sets an HttpOnly mf_sid cookie when none is sent', async () => {
      const res = await request(app).get('/api/downloads');
      expect(res.status).toBe(200);
      const setCookie = res.headers['set-cookie'];
      expect(Array.isArray(setCookie)).toBe(true);
      expect(setCookie[0]).toMatch(/^mf_sid=[a-f0-9]{32};/);
      expect(setCookie[0]).toContain('HttpOnly');
      expect(setCookie[0]).toContain('SameSite=Lax');
      expect(setCookie[0]).toContain('Path=/');
    });

    it('does not issue a new cookie when a valid mf_sid cookie is sent', async () => {
      const validSid = '0123456789abcdef0123456789abcdef';
      const res = await request(app)
        .get('/api/downloads')
        .set('Cookie', `mf_sid=${validSid}`);

      expect(res.status).toBe(200);
      expect(res.headers['set-cookie']).toBeUndefined();
    });

    it('replaces an invalid or garbage mf_sid cookie', async () => {
      const res = await request(app)
        .get('/api/downloads')
        .set('Cookie', 'mf_sid=not-a-valid-hex-id!!');

      expect(res.status).toBe(200);
      const setCookie = res.headers['set-cookie'];
      expect(Array.isArray(setCookie)).toBe(true);
      expect(setCookie[0]).toMatch(/^mf_sid=[a-f0-9]{32};/);
      expect(setCookie[0]).not.toContain('not-a-valid-hex-id');
    });
  });

  describe('Cross-user isolation & private field stripping', () => {
    it('isolates jobs between two supertest agents and hides private fields', async () => {
      const agentA = request.agent(app);
      const agentB = request.agent(app);

      // Legacy null-owner row must be visible to nobody
      const legacyJob = createJob({
        url: 'https://archive.org/details/legacy',
        type: 'audio',
        title: 'Legacy Null Owner',
      });

      const createRes = await agentA.post('/api/downloads').send({
        url: 'https://archive.org/details/isolation_track',
        type: 'audio',
        scope: 'single',
        format: 'mp3',
        quality: '320',
        authorized: true,
        title: 'Agent A Track',
      });

      expect(createRes.status).toBe(201);
      const jobA = createRes.body.data;
      assertNoPrivateFields(jobA);

      // A sees its own job
      const listA = await agentA.get('/api/downloads');
      expect(listA.status).toBe(200);
      expect(listA.body.data).toHaveLength(1);
      expect(listA.body.data[0].id).toBe(jobA.id);
      assertNoPrivateFields(listA.body.data[0]);

      const getA = await agentA.get(`/api/downloads/${jobA.id}`);
      expect(getA.status).toBe(200);
      assertNoPrivateFields(getA.body.data);

      // B's list is empty (neither A's job nor legacy null-owner job)
      const listB = await agentB.get('/api/downloads');
      expect(listB.status).toBe(200);
      expect(listB.body.data).toEqual([]);

      // B gets 404 JOB_NOT_FOUND on every single-job endpoint for A's job and legacy job
      const forbiddenChecks = [
        agentB.get(`/api/downloads/${jobA.id}`),
        agentB.get(`/api/downloads/${jobA.id}/file`),
        agentB.get(`/api/downloads/${jobA.id}/items`),
        agentB.get(`/api/downloads/${jobA.id}/archive`),
        agentB.post(`/api/downloads/${jobA.id}/cancel`),
        agentB.post(`/api/downloads/${jobA.id}/retry`),
        agentB.delete(`/api/downloads/${jobA.id}`),
        agentB.get(`/api/events/${jobA.id}`),
        agentA.get(`/api/downloads/${legacyJob.id}`),
      ];

      const responses = await Promise.all(forbiddenChecks);
      for (const res of responses) {
        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe('JOB_NOT_FOUND');
      }

      // Cancel + retry as A also strip private fields
      const cancelA = await agentA.post(`/api/downloads/${jobA.id}/cancel`);
      expect(cancelA.status).toBe(200);
      assertNoPrivateFields(cancelA.body.data);

      const retryA = await agentA.post(`/api/downloads/${jobA.id}/retry`);
      expect(retryA.status).toBe(200);
      assertNoPrivateFields(retryA.body.data);
    });
  });

  describe('SSE per-owner isolation and connection limits', () => {
    it('routes job events only to the owning user and enforces MAX_SSE_PER_USER', async () => {
      process.env.MAX_SSE_PER_USER = '2';
      resetEnvCache();
      app = createApp();

      const server = await new Promise((resolve) => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
      });
      const { port } = server.address();

      const ownerA = 'a'.repeat(32);
      const ownerB = 'b'.repeat(32);
      const cookieA = `mf_sid=${ownerA}`;
      const cookieB = `mf_sid=${ownerB}`;

      const openStreams = [];
      try {
        const streamA = await openSseStream(port, '/api/events', cookieA);
        const streamB = await openSseStream(port, '/api/events', cookieB);
        openStreams.push(streamA, streamB);

        const jobA = createJob({
          url: 'https://archive.org/details/sse_a',
          type: 'audio',
          title: 'SSE Owner A',
          ownerId: ownerA,
        });

        updateJob(jobA.id, { state: 'downloading', progress_percent: 42 });

        await new Promise((r) => setTimeout(r, 50));

        const aJoined = streamA.events.join('\n');
        const bJoined = streamB.events.join('\n');

        expect(aJoined).toContain('event: job:progress');
        expect(aJoined).toContain(jobA.id);
        expect(aJoined).not.toContain('owner_id');
        expect(aJoined).not.toContain('output_path');
        expect(aJoined).not.toContain('archive_path');

        expect(bJoined).not.toContain(jobA.id);
        expect(bJoined).not.toContain('job:progress');

        // Open 2nd SSE connection for ownerA (reaches MAX_SSE_PER_USER = 2)
        const streamA2 = await openSseStream(port, `/api/events/${jobA.id}`, cookieA);
        openStreams.push(streamA2);

        // 3rd SSE connection for ownerA must return 429 SSE_LIMIT
        const cappedRes = await request(app)
          .get('/api/events')
          .set('Cookie', cookieA);
        expect(cappedRes.status).toBe(429);
        expect(cappedRes.body.error.code).toBe('SSE_LIMIT');
      } finally {
        for (const s of openStreams) {
          s.req.destroy();
          s.res.destroy();
        }
        await new Promise((resolve) => server.close(resolve));
      }
    });
  });

  describe('Database migration for legacy schema', () => {
    it('adds owner_id column and idx_jobs_owner to an existing DB missing owner_id', () => {
      closeDatabase();
      const legacyDbPath = path.join(os.tmpdir(), `mf-legacy-${Date.now()}.db`);

      // Simulate pre-migration jobs table without owner_id
      const raw = new Database(legacyDbPath);
      raw.exec(`
        CREATE TABLE jobs (
          id TEXT PRIMARY KEY,
          url TEXT NOT NULL,
          type TEXT NOT NULL,
          scope TEXT NOT NULL,
          format TEXT NOT NULL,
          quality TEXT NOT NULL,
          state TEXT NOT NULL,
          created_at TEXT DEFAULT (datetime('now'))
        );
        INSERT INTO jobs (id, url, type, scope, format, quality, state)
        VALUES ('old-1', 'https://archive.org/details/old', 'audio', 'single', 'mp3', '320', 'completed');
      `);
      raw.close();

      try {
        const migratedDb = initDatabase(legacyDbPath);
        const cols = migratedDb.prepare('PRAGMA table_info(jobs)').all();
        expect(cols.some((c) => c.name === 'owner_id')).toBe(true);

        const indexes = migratedDb.prepare("PRAGMA index_list('jobs')").all();
        expect(indexes.some((idx) => idx.name === 'idx_jobs_owner')).toBe(true);

        const row = migratedDb.prepare('SELECT * FROM jobs WHERE id = ?').get('old-1');
        expect(row.owner_id).toBeNull();
      } finally {
        closeDatabase();
        try {
          if (fs.existsSync(legacyDbPath)) fs.unlinkSync(legacyDbPath);
        } catch (_) {}
      }
    });
  });
});
