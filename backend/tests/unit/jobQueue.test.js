import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { createApp } from '../../src/app.js';
import { initDatabase, closeDatabase } from '../../src/database/index.js';
import { resetEnvCache } from '../../src/config/env.js';
import {
  createJob,
  getJob,
  updateJob,
  cancelJob,
} from '../../src/services/jobManager.js';
import {
  enqueueJob,
  removeFromQueue,
  getQueueStats,
  setWorkerRunner,
  resetQueueForTests,
} from '../../src/services/jobQueue.js';

describe('Job Queue, Concurrency Caps, Cancellation, and Timeouts', () => {
  let dbPath;
  const savedEnv = { ...process.env };
  let deferreds = [];
  let active = 0;
  let maxObservedActive = 0;
  let hanging = false;
  let mockWorker;

  beforeEach(() => {
    deferreds = [];
    active = 0;
    maxObservedActive = 0;
    hanging = false;
    resetEnvCache();
    resetQueueForTests();

    dbPath = path.join(os.tmpdir(), `mf-queue-${Date.now()}-${Math.random()}.db`);
    initDatabase(dbPath);

    mockWorker = vi.fn(async (job) => {
      active += 1;
      maxObservedActive = Math.max(maxObservedActive, active);

      try {
        if (hanging) {
          await new Promise(() => {});
          return;
        }

        let resolveFn;
        const p = new Promise((resolve) => {
          resolveFn = resolve;
        });
        deferreds.push({ jobId: job.id, resolve: resolveFn });
        await p;

        const current = getJob(job.id);
        if (current && !['failed', 'cancelled'].includes(current.state)) {
          updateJob(job.id, { state: 'completed', progress_percent: 100 });
        }
      } finally {
        active -= 1;
      }
    });

    setWorkerRunner(mockWorker);
  });

  afterEach(async () => {
    vi.useRealTimers();
    while (deferreds.length > 0) {
      deferreds.shift().resolve();
    }
    await new Promise((r) => setTimeout(r, 10));
    resetQueueForTests();
    closeDatabase();
    process.env = { ...savedEnv };
    resetEnvCache();
    try {
      if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
    } catch (_) {}
  });

  it('queues excess jobs under MAX_CONCURRENT_JOBS=1 and starts the next when the first settles', async () => {
    process.env.MAX_CONCURRENT_JOBS = '1';
    resetEnvCache();

    const job1 = createJob({
      url: 'https://archive.org/details/q1',
      type: 'audio',
      ownerId: 'a'.repeat(32),
    });
    const job2 = createJob({
      url: 'https://archive.org/details/q2',
      type: 'audio',
      ownerId: 'b'.repeat(32),
    });

    enqueueJob(job1.id);
    enqueueJob(job2.id);

    await Promise.resolve();

    expect(mockWorker).toHaveBeenCalledTimes(1);
    expect(mockWorker.mock.calls[0][0].id).toBe(job1.id);
    expect(getJob(job2.id).state).toBe('queued');
    expect(getQueueStats()).toEqual({ queued: 1, running: 1 });

    // Settle job 1 -> job 2 must now start
    deferreds.shift().resolve();
    await new Promise((r) => setTimeout(r, 20));

    expect(mockWorker).toHaveBeenCalledTimes(2);
    expect(mockWorker.mock.calls[1][0].id).toBe(job2.id);
    expect(maxObservedActive).toBe(1);

    deferreds.shift().resolve();
    await new Promise((r) => setTimeout(r, 20));
    expect(getQueueStats()).toEqual({ queued: 0, running: 0 });
  });

  it('allows cancelling a queued job before it starts', async () => {
    process.env.MAX_CONCURRENT_JOBS = '1';
    resetEnvCache();

    const job1 = createJob({
      url: 'https://archive.org/details/qc1',
      type: 'audio',
      ownerId: 'a'.repeat(32),
    });
    const job2 = createJob({
      url: 'https://archive.org/details/qc2',
      type: 'audio',
      ownerId: 'b'.repeat(32),
    });

    enqueueJob(job1.id);
    enqueueJob(job2.id);

    expect(getQueueStats().queued).toBe(1);

    const cancelled = await cancelJob(job2.id);
    expect(cancelled.state).toBe('cancelled');
    expect(getQueueStats().queued).toBe(0);

    // Finish job1; job2 must never run
    deferreds.shift().resolve();
    await new Promise((r) => setTimeout(r, 20));
    expect(mockWorker).toHaveBeenCalledTimes(1);
  });

  it('returns 429 TOO_MANY_JOBS and 429 QUEUE_FULL appropriately', async () => {
    process.env.MAX_CONCURRENT_JOBS = '1';
    process.env.MAX_JOBS_PER_USER = '2';
    process.env.MAX_QUEUED_JOBS = '2';
    resetEnvCache();

    const app = createApp();
    const agentA = request.agent(app);
    const agentB = request.agent(app);

    const payload = (slug) => ({
      url: `https://archive.org/details/${slug}`,
      type: 'audio',
      scope: 'single',
      format: 'mp3',
      quality: '320',
      authorized: true,
    });

    // Agent A creates 2 jobs: job1 runs, job2 is queued (queued = 1)
    const r1 = await agentA.post('/api/downloads').send(payload('u1'));
    const r2 = await agentA.post('/api/downloads').send(payload('u2'));
    expect(r1.status).toBe(201);
    expect(r2.status).toBe(201);

    // Agent A's 3rd job hits TOO_MANY_JOBS (MAX_JOBS_PER_USER = 2)
    const r3 = await agentA.post('/api/downloads').send(payload('u3'));
    expect(r3.status).toBe(429);
    expect(r3.body.error.code).toBe('TOO_MANY_JOBS');

    // Agent B creates 1 job (now queued = 2, hitting MAX_QUEUED_JOBS = 2)
    const b1 = await agentB.post('/api/downloads').send(payload('b1'));
    expect(b1.status).toBe(201);

    // Next job from Agent B hits QUEUE_FULL
    const b2 = await agentB.post('/api/downloads').send(payload('b2'));
    expect(b2.status).toBe(429);
    expect(b2.body.error.code).toBe('QUEUE_FULL');

    // Clean queued items
    removeFromQueue(r2.body.data.id);
    removeFromQueue(b1.body.data.id);
  });

  it('marks a job as failed with the time-limit message when JOB_TIMEOUT_MINUTES expires', async () => {
    vi.useFakeTimers();
    process.env.MAX_CONCURRENT_JOBS = '1';
    process.env.JOB_TIMEOUT_MINUTES = '1';
    resetEnvCache();
    hanging = true;

    const job = createJob({
      url: 'https://archive.org/details/timeout_job',
      type: 'audio',
      ownerId: 'c'.repeat(32),
    });

    enqueueJob(job.id);
    await vi.advanceTimersByTimeAsync(60 * 1000);

    const failed = getJob(job.id);
    expect(failed.state).toBe('failed');
    expect(failed.error_message).toBe('Job exceeded the time limit');
    expect(getQueueStats()).toEqual({ queued: 0, running: 0 });
  });
});
