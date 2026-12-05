import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { initDatabase, closeDatabase, getDatabase } from '../../src/database/index.js';
import { resetEnvCache } from '../../src/config/env.js';
import {
  createJob,
  getJob,
  updateJob,
  createPlaylistItem,
  getPlaylistItems,
} from '../../src/services/jobManager.js';
import { invalidateStorageUsageCache } from '../../src/services/storageService.js';
import { runCleanup } from '../../src/services/cleanupService.js';

describe('Storage Cleanup Service (runCleanup)', () => {
  let dbPath;
  let storageDir;
  const savedEnv = { ...process.env };

  beforeEach(() => {
    dbPath = path.join(os.tmpdir(), `mf-cleanup-db-${Date.now()}-${Math.random()}.db`);
    storageDir = path.join(os.tmpdir(), `mf-cleanup-store-${Date.now()}-${Math.random()}`);
    fs.mkdirSync(storageDir, { recursive: true });

    process.env.STORAGE_DIR = storageDir;
    process.env.FILE_TTL_HOURS = '24';
    process.env.JOB_RECORD_TTL_DAYS = '7';
    process.env.MAX_STORAGE_GB = '10';
    resetEnvCache();
    invalidateStorageUsageCache();
    initDatabase(dbPath);
  });

  afterEach(() => {
    closeDatabase();
    process.env = { ...savedEnv };
    resetEnvCache();
    invalidateStorageUsageCache();
    try {
      if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
    } catch (_) {}
    try {
      if (fs.existsSync(storageDir)) fs.rmSync(storageDir, { recursive: true, force: true });
    } catch (_) {}
  });

  function seedJobDir(jobId, sizeBytes = 1024, filename = 'track.mp3') {
    const dir = path.join(storageDir, jobId);
    fs.mkdirSync(dir, { recursive: true });
    const filePath = path.join(dir, filename);
    fs.writeFileSync(filePath, Buffer.alloc(sizeBytes, 'a'));
    return { dir, filePath };
  }

  it('expires completed jobs older than FILE_TTL_HOURS and cleans old failed dirs without touching active jobs', async () => {
    const db = getDatabase();

    // 1. Old completed playlist job (> 24h)
    const expiredJob = createJob({ url: 'https://archive.org/details/old_done', scope: 'playlist', ownerId: 'a'.repeat(32) });
    const { dir: expDir, filePath: expFile } = seedJobDir(expiredJob.id, 512, 'item1.mp3');
    const itemId = createPlaylistItem({ jobId: expiredJob.id, itemIndex: 1, title: 'Item 1', url: 'https://archive.org/1' });
    db.prepare(`UPDATE playlist_items SET state = 'completed', output_path = ? WHERE id = ?`).run(expFile, itemId);
    db.prepare(
      `UPDATE jobs SET state = 'completed', output_path = ?, output_filename = 'item1.mp3', archive_path = '/tmp/a.zip', completed_at = datetime('now', '-25 hours') WHERE id = ?`
    ).run(expFile, expiredJob.id);

    // 2. Old failed job (> 1h) -> directory removed, state stays 'failed'
    const failedJob = createJob({ url: 'https://archive.org/details/old_fail', ownerId: 'a'.repeat(32) });
    const { dir: failDir } = seedJobDir(failedJob.id, 256, 'partial.mp3');
    db.prepare(`UPDATE jobs SET state = 'failed', updated_at = datetime('now', '-2 hours') WHERE id = ?`).run(failedJob.id);

    // 3. Active downloading job with old timestamp -> must NEVER be touched
    const activeJob = createJob({ url: 'https://archive.org/details/active', ownerId: 'a'.repeat(32) });
    const { dir: activeDir } = seedJobDir(activeJob.id, 512, 'raw.mp3');
    db.prepare(`UPDATE jobs SET state = 'downloading', updated_at = datetime('now', '-48 hours') WHERE id = ?`).run(activeJob.id);

    // 4. Recent completed job (< 24h) -> must stay completed
    const freshJob = createJob({ url: 'https://archive.org/details/fresh', ownerId: 'a'.repeat(32) });
    const { dir: freshDir } = seedJobDir(freshJob.id, 256, 'fresh.mp3');
    updateJob(freshJob.id, { state: 'completed', output_filename: 'fresh.mp3', completed_at: new Date().toISOString() });

    const summary = await runCleanup();

    expect(summary.expiredCount).toBe(1);
    expect(summary.cleanedFailedDirs).toBe(1);
    expect(fs.existsSync(expDir)).toBe(false);
    expect(fs.existsSync(failDir)).toBe(false);
    expect(fs.existsSync(activeDir)).toBe(true);
    expect(fs.existsSync(freshDir)).toBe(true);

    const updatedExp = getJob(expiredJob.id);
    expect(updatedExp.state).toBe('expired');
    expect(updatedExp.output_path).toBeNull();
    expect(updatedExp.output_filename).toBeNull();
    expect(updatedExp.archive_path).toBeNull();
    expect(getPlaylistItems(expiredJob.id)[0].output_path).toBeNull();

    expect(getJob(failedJob.id).state).toBe('failed');
    expect(getJob(activeJob.id).state).toBe('downloading');
    expect(getJob(freshJob.id).state).toBe('completed');
  });

  it('evicts oldest terminal jobs first when storage exceeds MAX_STORAGE_GB until under 90% of cap', async () => {
    const db = getDatabase();
    // Cap = 10 KB (10240 bytes); 90% = 9216 bytes
    process.env.MAX_STORAGE_GB = String(10240 / (1024 * 1024 * 1024));
    resetEnvCache();

    const j1 = createJob({ url: 'https://archive.org/details/j1', ownerId: 'a'.repeat(32) });
    const j2 = createJob({ url: 'https://archive.org/details/j2', ownerId: 'a'.repeat(32) });
    const j3 = createJob({ url: 'https://archive.org/details/j3', ownerId: 'a'.repeat(32) });
    const active = createJob({ url: 'https://archive.org/details/act', ownerId: 'a'.repeat(32) });

    // Each completed job has 5 KB -> 15 KB total > 10 KB cap
    const { dir: d1 } = seedJobDir(j1.id, 5000, 'j1.mp3');
    const { dir: d2 } = seedJobDir(j2.id, 5000, 'j2.mp3');
    const { dir: d3 } = seedJobDir(j3.id, 5000, 'j3.mp3');
    const { dir: dAct } = seedJobDir(active.id, 100, 'act.mp3');

    db.prepare(`UPDATE jobs SET state = 'completed', completed_at = datetime('now', '-3 hours') WHERE id = ?`).run(j1.id);
    db.prepare(`UPDATE jobs SET state = 'completed', completed_at = datetime('now', '-2 hours') WHERE id = ?`).run(j2.id);
    db.prepare(`UPDATE jobs SET state = 'completed', completed_at = datetime('now', '-1 hours') WHERE id = ?`).run(j3.id);
    db.prepare(`UPDATE jobs SET state = 'processing' WHERE id = ?`).run(active.id);

    const summary = await runCleanup();

    // Evicting j1 (15KB -> 10KB, still > 9216) and j2 (10KB -> 5KB < 9216) leaves j3 and active
    expect(summary.evictedCount).toBe(2);
    expect(fs.existsSync(d1)).toBe(false);
    expect(fs.existsSync(d2)).toBe(false);
    expect(fs.existsSync(d3)).toBe(true);
    expect(fs.existsSync(dAct)).toBe(true);
    expect(getJob(j1.id).state).toBe('expired');
    expect(getJob(j2.id).state).toBe('expired');
    expect(getJob(j3.id).state).toBe('completed');
    expect(getJob(active.id).state).toBe('processing');
  });

  it('removes orphan directories older than 1 hour and purges terminal records older than JOB_RECORD_TTL_DAYS', async () => {
    const db = getDatabase();

    // Old orphan (> 1h) vs recent orphan (< 1h)
    const oldOrphanDir = path.join(storageDir, crypto.randomUUID());
    const newOrphanDir = path.join(storageDir, crypto.randomUUID());
    fs.mkdirSync(oldOrphanDir, { recursive: true });
    fs.mkdirSync(newOrphanDir, { recursive: true });
    fs.writeFileSync(path.join(oldOrphanDir, 'junk.bin'), '12345');
    fs.writeFileSync(path.join(newOrphanDir, 'fresh.bin'), '12345');

    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
    fs.utimesSync(oldOrphanDir, twoHoursAgo, twoHoursAgo);

    // Old terminal record (> 7 days) with cascaded playlist_item
    const oldExpired = createJob({ url: 'https://archive.org/details/purge', scope: 'playlist', ownerId: 'a'.repeat(32) });
    createPlaylistItem({ jobId: oldExpired.id, itemIndex: 1, title: 'T1', url: 'https://archive.org/1' });
    db.prepare(`UPDATE jobs SET state = 'expired', updated_at = datetime('now', '-8 days') WHERE id = ?`).run(oldExpired.id);

    // Recent expired record (1 day old) -> kept
    const recentExpired = createJob({ url: 'https://archive.org/details/keep', ownerId: 'a'.repeat(32) });
    db.prepare(`UPDATE jobs SET state = 'expired', updated_at = datetime('now', '-1 days') WHERE id = ?`).run(recentExpired.id);

    const summary = await runCleanup();

    expect(summary.orphansRemoved).toBe(1);
    expect(summary.purgedRecords).toBe(1);
    expect(fs.existsSync(oldOrphanDir)).toBe(false);
    expect(fs.existsSync(newOrphanDir)).toBe(true);
    expect(getJob(oldExpired.id)).toBeUndefined();
    expect(getPlaylistItems(oldExpired.id)).toEqual([]);
    expect(getJob(recentExpired.id)).toBeDefined();
  });
});
