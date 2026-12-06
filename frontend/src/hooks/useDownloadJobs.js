import { useState, useEffect, useCallback, useRef } from 'react';
import {
  getDownloadJobs,
  createDownloadJob,
  deleteJobApi,
  cancelJobApi,
  retryJobApi,
  createJobEventSource,
} from '../services/api';

const ACTIVE_STATES = new Set(['queued', 'inspecting', 'downloading', 'processing', 'zipping']);

const INITIAL_BACKOFF_MS = 2000;
const MAX_BACKOFF_MS = 30000;

export function useDownloadJobs() {
  const [jobs, setJobs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const sseRef = useRef(null);
  const pollRef = useRef(null);
  const reconnectRef = useRef(null);
  const backoffRef = useRef(INITIAL_BACKOFF_MS);
  const mountedRef = useRef(false);

  // Merge a single updated job snapshot into the jobs list
  const mergeJob = useCallback((updatedJob) => {
    setJobs((prev) => {
      const idx = prev.findIndex((j) => j.id === updatedJob.id);
      if (idx === -1) {
        // New job appeared (e.g. created in another tab) — prepend
        return [updatedJob, ...prev];
      }
      const next = [...prev];
      next[idx] = updatedJob;
      return next;
    });
  }, []);

  const fetchJobs = useCallback(async () => {
    try {
      const data = await getDownloadJobs();
      if (mountedRef.current) {
        setJobs(data);
        setError(null);
      }
      return data;
    } catch (err) {
      if (mountedRef.current) {
        setError(err.message || 'Failed to load download jobs');
      }
      return [];
    }
  }, []);

  const clearPollTimer = useCallback(() => {
    if (pollRef.current) {
      clearTimeout(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  const clearReconnectTimer = useCallback(() => {
    if (reconnectRef.current) {
      clearTimeout(reconnectRef.current);
      reconnectRef.current = null;
    }
  }, []);

  // Lazy poll — single timer fallback when SSE is unavailable/errored
  const schedulePoll = useCallback((delayMs = 3000) => {
    if (!mountedRef.current) return;
    clearPollTimer();
    pollRef.current = setTimeout(async () => {
      pollRef.current = null;
      if (!mountedRef.current) return;
      const latest = await fetchJobs();
      if (!mountedRef.current) return;
      const hasActive = latest.some((j) => ACTIVE_STATES.has(j.state));
      if (hasActive) schedulePoll(2500);
    }, delayMs);
  }, [clearPollTimer, fetchJobs]);

  const connectSse = useCallback(() => {
    if (!mountedRef.current) return;

    if (sseRef.current) {
      sseRef.current.close();
      sseRef.current = null;
    }

    try {
      const es = createJobEventSource(null); // owner-scoped stream: /api/events
      sseRef.current = es;

      const handleJobEvent = (e) => {
        try {
          const data = JSON.parse(e.data);
          if (data && data.id) {
            mergeJob(data);
          }
        } catch (_) {}
      };

      es.addEventListener('job:progress', handleJobEvent);
      es.addEventListener('job:completed', handleJobEvent);
      es.addEventListener('job:failed', handleJobEvent);
      es.addEventListener('job:cancelled', handleJobEvent);

      es.addEventListener('connected', () => {
        if (!mountedRef.current) return;
        backoffRef.current = INITIAL_BACKOFF_MS;
        clearPollTimer();
        clearReconnectTimer();
        setError(null);
        fetchJobs();
      });

      es.onerror = () => {
        if (!mountedRef.current) return;

        if (es.readyState === EventSource.CLOSED) {
          es.close();
          if (sseRef.current === es) {
            sseRef.current = null;
          }

          clearReconnectTimer();
          const delay = backoffRef.current;
          backoffRef.current = Math.min(delay * 2, MAX_BACKOFF_MS);

          fetchJobs();
          reconnectRef.current = setTimeout(() => {
            reconnectRef.current = null;
            if (mountedRef.current) {
              connectSse();
            }
          }, delay);
        }

        // Fall back to polling while SSE is disconnected
        schedulePoll(5000);
      };
    } catch (_) {
      // EventSource not available (e.g. test environment)
      schedulePoll(3000);
    }
  }, [clearPollTimer, clearReconnectTimer, fetchJobs, mergeJob, schedulePoll]);

  useEffect(() => {
    let cancelled = false;
    mountedRef.current = true;
    backoffRef.current = INITIAL_BACKOFF_MS;

    // Establish the session cookie via fetchJobs before opening EventSource
    fetchJobs().finally(() => {
      if (!cancelled) {
        connectSse();
      }
    });

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && !cancelled) {
        fetchJobs();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      cancelled = true;
      mountedRef.current = false;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (sseRef.current) {
        sseRef.current.close();
        sseRef.current = null;
      }
      clearPollTimer();
      clearReconnectTimer();
    };
  }, [fetchJobs, connectSse, clearPollTimer, clearReconnectTimer]);

  const addJob = async (payload) => {
    setLoading(true);
    setError(null);
    try {
      const newJob = await createDownloadJob(payload);
      setJobs((prev) => [newJob, ...prev]);
      return newJob;
    } catch (err) {
      setError(err.message || 'Failed to create job');
      throw err;
    } finally {
      setLoading(false);
    }
  };

  const removeJob = async (id) => {
    try {
      await deleteJobApi(id);
      setJobs((prev) => prev.filter((j) => j.id !== id));
    } catch (err) {
      setError(err.message || 'Failed to delete job');
    }
  };

  const cancelJob = async (id) => {
    try {
      const updated = await cancelJobApi(id);
      if (updated) mergeJob(updated);
    } catch (err) {
      setError(err.message || 'Failed to cancel job');
    }
  };

  const retryJob = async (id) => {
    try {
      const updated = await retryJobApi(id);
      if (updated) mergeJob(updated);
    } catch (err) {
      setError(err.message || 'Failed to retry job');
    }
  };

  return {
    jobs,
    loading,
    error,
    refreshJobs: fetchJobs,
    createJob: addJob,
    removeJob,
    cancelJob,
    retryJob,
  };
}
