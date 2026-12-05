import { getEnv } from '../config/env.js';
import { logger } from '../middleware/logger.js';
import {
  getJob,
  updateJob,
  abortActiveJob,
  processAudioJob,
  processVideoJob,
  processPlaylistAudioJob,
  processPlaylistVideoJob,
} from './jobManager.js';

const queue = [];
let runningCount = 0;

function defaultWorkerRunner(job) {
  if (job.scope === 'playlist') {
    return job.type === 'video'
      ? processPlaylistVideoJob(job.id)
      : processPlaylistAudioJob(job.id);
  }

  return job.type === 'video'
    ? processVideoJob(job.id)
    : processAudioJob(job.id);
}

let workerRunner = defaultWorkerRunner;

export function setWorkerRunner(fn) {
  workerRunner = fn || defaultWorkerRunner;
}

export function resetQueueForTests() {
  queue.length = 0;
  runningCount = 0;
  workerRunner = defaultWorkerRunner;
}

async function startJob(job) {
  const env = getEnv();
  const timeoutMs = env.JOB_TIMEOUT_MINUTES * 60 * 1000;
  let timer = null;

  try {
    await new Promise((resolve, reject) => {
      timer = setTimeout(() => {
        logger.warn(
          { jobId: job.id, timeoutMinutes: env.JOB_TIMEOUT_MINUTES },
          'Job exceeded the time limit'
        );
        updateJob(job.id, {
          state: 'failed',
          error_message: 'Job exceeded the time limit',
          speed: null,
          eta: null,
        });
        abortActiveJob(job.id);
        resolve();
      }, timeoutMs);

      Promise.resolve()
        .then(() => workerRunner(job))
        .then(resolve, reject);
    });
  } catch (err) {
    logger.error({ jobId: job.id, err: err.message }, 'Unhandled error in queued job worker');
  } finally {
    if (timer !== null) {
      clearTimeout(timer);
    }
  }
}

function drainQueue() {
  const env = getEnv();

  while (runningCount < env.MAX_CONCURRENT_JOBS && queue.length > 0) {
    const jobId = queue.shift();
    const job = getJob(jobId);
    if (!job || job.state !== 'queued') {
      continue;
    }

    runningCount += 1;
    startJob(job).finally(() => {
      runningCount = Math.max(0, runningCount - 1);
      drainQueue();
    });
  }
}

export function enqueueJob(jobId) {
  if (!queue.includes(jobId)) {
    queue.push(jobId);
  }
  drainQueue();
}

export function removeFromQueue(jobId) {
  const index = queue.indexOf(jobId);
  if (index !== -1) {
    queue.splice(index, 1);
    return true;
  }
  return false;
}

export function getQueueStats() {
  return {
    queued: queue.length,
    running: runningCount,
  };
}
