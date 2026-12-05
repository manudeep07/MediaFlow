import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { initDatabase, closeDatabase } from '../../src/database/index.js';
import { cleanupJobDirectory } from '../../src/services/storageService.js';

vi.mock('../../src/adapters/ytdlpAdapter.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    downloadVideoStream: vi.fn(async (_url, tempOutputPath, _options, onProgress) => {
      const dir = path.dirname(tempOutputPath);
      await fs.writeFile(path.join(dir, 'raw_video.fv720.mp4'), 'video');
      await fs.writeFile(path.join(dir, 'raw_video.fa1.m4a'), 'audio');

      if (onProgress) {
        for (const p of [0, 1, 50, 100]) {
          onProgress({ percent: p, total: '10MiB', speed: '1MiB/s', eta: '00:01', stream: 1 });
        }
        for (const p of [0, 25, 100]) {
          onProgress({ percent: p, total: '2MiB', speed: '1MiB/s', eta: '00:00', stream: 2 });
        }
      }
      return { tempOutputPath };
    }),
  };
});

import { createJob, getJob, processVideoJob } from '../../src/services/jobManager.js';

describe('processVideoJob unmerged stream failure', () => {
  let dbPath;
  let createdJobId;

  beforeEach(() => {
    dbPath = path.join(os.tmpdir(), `mf_unmerged_${Date.now()}.db`);
    initDatabase(dbPath);
  });

  afterEach(async () => {
    if (createdJobId) {
      await cleanupJobDirectory(createdJobId);
      createdJobId = null;
    }
    closeDatabase();
    try {
      if (fsSync.existsSync(dbPath)) fsSync.unlinkSync(dbPath);
    } catch (_) {}
  });

  it('fails the job with the not-merged error when two raw_video files remain on disk', async () => {
    const job = createJob({
      url: 'https://archive.org/details/sample_video',
      type: 'video',
      scope: 'single',
      format: 'mp4',
      quality: '720p',
      title: 'Sample Video',
    });
    createdJobId = job.id;

    await processVideoJob(job.id);

    const updated = getJob(job.id);
    expect(updated.state).toBe('failed');
    expect(updated.error_message).toContain(
      'Video and audio streams were not merged. Check that ffmpeg is installed and FFMPEG_PATH is correct.'
    );
  });
});
