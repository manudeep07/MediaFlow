import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { createApp } from '../../src/app.js';
import { initDatabase, closeDatabase, getDatabase } from '../../src/database/index.js';
import { resetEnvCache } from '../../src/config/env.js';
import { createJob, updateJob } from '../../src/services/jobManager.js';

describe('Safer File Serving (/file, /archive, UUID validation) & Production Health', () => {
  let app;
  let dbPath;
  let storageDir;
  const savedEnv = { ...process.env };
  const ownerId = 'd'.repeat(32);
  const ownerCookie = `mf_sid=${ownerId}`;

  beforeEach(() => {
    dbPath = path.join(os.tmpdir(), `mf-files-db-${Date.now()}-${Math.random()}.db`);
    storageDir = path.join(os.tmpdir(), `mf-files-store-${Date.now()}-${Math.random()}`);
    fs.mkdirSync(storageDir, { recursive: true });
    process.env.STORAGE_DIR = storageDir;
    resetEnvCache();
    initDatabase(dbPath);
    app = createApp();
  });

  afterEach(() => {
    closeDatabase();
    process.env = { ...savedEnv };
    resetEnvCache();
    try {
      if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
    } catch (_) {}
    try {
      if (fs.existsSync(storageDir)) fs.rmSync(storageDir, { recursive: true, force: true });
    } catch (_) {}
  });

  it('sends RFC 5987 Content-Disposition with ASCII fallback for non-ASCII filenames', async () => {
    const job = createJob({
      url: 'https://archive.org/details/non_ascii',
      type: 'audio',
      ownerId,
    });
    const jobDir = path.join(storageDir, job.id);
    fs.mkdirSync(jobDir, { recursive: true });
    const filename = 'Café — 音楽 "Live".mp3';
    const filePath = path.join(jobDir, 'output.mp3');
    fs.writeFileSync(filePath, '0123456789');

    updateJob(job.id, {
      state: 'completed',
      output_filename: filename,
      output_path: filePath,
    });

    const res = await request(app)
      .get(`/api/downloads/${job.id}/file`)
      .set('Cookie', ownerCookie);

    expect(res.status).toBe(200);
    const cd = res.headers['content-disposition'];
    expect(cd).toContain('attachment; filename="Caf_ _ __ _Live_.mp3";');
    expect(cd).toContain(`filename*=UTF-8''${encodeURIComponent(filename)}`);
  });

  it('handles valid byte ranges with 206 and returns 416 with Content-Range on invalid/unsatisfiable ranges', async () => {
    const job = createJob({
      url: 'https://archive.org/details/range_test',
      type: 'audio',
      ownerId,
    });
    const jobDir = path.join(storageDir, job.id);
    fs.mkdirSync(jobDir, { recursive: true });
    const filePath = path.join(jobDir, 'range.mp3');
    fs.writeFileSync(filePath, 'ABCDEFGHIJ'); // 10 bytes

    updateJob(job.id, {
      state: 'completed',
      output_filename: 'range.mp3',
      output_path: filePath,
    });

    const partial = await request(app)
      .get(`/api/downloads/${job.id}/file`)
      .set('Cookie', ownerCookie)
      .set('Range', 'bytes=2-5');
    expect(partial.status).toBe(206);
    expect(partial.headers['content-range']).toBe('bytes 2-5/10');
    expect(Buffer.from(partial.body).toString('utf8')).toBe('CDEF');

    for (const badRange of ['bytes=999-1000', 'bytes=5-2', 'bytes=abc-def', 'bytes=0-1,2-3', 'bytes=-']) {
      const res = await request(app)
        .get(`/api/downloads/${job.id}/file`)
        .set('Cookie', ownerCookie)
        .set('Range', badRange);
      expect(res.status).toBe(416);
      expect(res.headers['content-range']).toBe('bytes */10');
    }
  });

  it('returns 410 FILE_EXPIRED for expired jobs on /file and /archive', async () => {
    const db = getDatabase();
    const singleJob = createJob({
      url: 'https://archive.org/details/exp_single',
      scope: 'single',
      ownerId,
    });
    const playlistJob = createJob({
      url: 'https://archive.org/details/exp_playlist',
      scope: 'playlist',
      ownerId,
    });

    db.prepare(`UPDATE jobs SET state = 'expired' WHERE id IN (?, ?)`).run(
      singleJob.id,
      playlistJob.id
    );

    const fileRes = await request(app)
      .get(`/api/downloads/${singleJob.id}/file`)
      .set('Cookie', ownerCookie);
    expect(fileRes.status).toBe(410);
    expect(fileRes.body.error.code).toBe('FILE_EXPIRED');

    const archiveRes = await request(app)
      .get(`/api/downloads/${playlistJob.id}/archive`)
      .set('Cookie', ownerCookie);
    expect(archiveRes.status).toBe(410);
    expect(archiveRes.body.error.code).toBe('FILE_EXPIRED');
  });

  it('returns 404 JOB_NOT_FOUND for non-UUID :id params across all job routes', async () => {
    const badId = 'not-a-valid-uuid';
    const checks = [
      request(app).get(`/api/downloads/${badId}`).set('Cookie', ownerCookie),
      request(app).get(`/api/downloads/${badId}/file`).set('Cookie', ownerCookie),
      request(app).get(`/api/downloads/${badId}/items`).set('Cookie', ownerCookie),
      request(app).get(`/api/downloads/${badId}/archive`).set('Cookie', ownerCookie),
      request(app).post(`/api/downloads/${badId}/cancel`).set('Cookie', ownerCookie),
      request(app).post(`/api/downloads/${badId}/retry`).set('Cookie', ownerCookie),
      request(app).delete(`/api/downloads/${badId}`).set('Cookie', ownerCookie),
      request(app).get(`/api/events/${badId}`).set('Cookie', ownerCookie),
    ];

    const results = await Promise.all(checks);
    for (const res of results) {
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('JOB_NOT_FOUND');
    }
  });

  it('returns minimal { success: true, status } from /api/health in production mode', async () => {
    process.env.NODE_ENV = 'production';
    delete process.env.HEALTH_DETAILS;
    resetEnvCache();

    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(['healthy', 'degraded']).toContain(res.body.status);
    expect(Object.keys(res.body).sort()).toEqual(['status', 'success']);
    expect(res.body).not.toHaveProperty('node');
    expect(res.body).not.toHaveProperty('database');
    expect(res.body).not.toHaveProperty('binaries');
    expect(res.body).not.toHaveProperty('configuration');
  }, 15000);
});
