const API_BASE = '/api';

async function fetchJson(url, options, fallbackMessage) {
  const response = await fetch(url, options);
  const payload = await response.json();
  if (!response.ok || !payload.success) {
    const err = new Error(payload?.error?.message || fallbackMessage(response.status));
    if (payload?.error?.code) {
      err.code = payload.error.code;
    }
    throw err;
  }
  return payload;
}

export async function getHealth() {
  const response = await fetch(`${API_BASE}/health`, {
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Health check failed (${response.status}): ${errorText}`);
  }
  return response.json();
}

export async function inspectMedia(url) {
  const data = await fetchJson(
    `${API_BASE}/media/inspect`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ url }),
    },
    (status) => `Inspection failed with status ${status}`
  );
  return data.data;
}

export async function createDownloadJob(payload) {
  const data = await fetchJson(
    `${API_BASE}/downloads`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
    },
    (status) => `Failed to create download job (${status})`
  );
  return data.data;
}

export async function getDownloadJobs() {
  const data = await fetchJson(
    `${API_BASE}/downloads`,
    { headers: { Accept: 'application/json' } },
    () => 'Failed to fetch jobs'
  );
  return data.data || [];
}

export async function getJobStatus(jobId) {
  const data = await fetchJson(
    `${API_BASE}/downloads/${jobId}`,
    { headers: { Accept: 'application/json' } },
    () => 'Failed to fetch job status'
  );
  return data.data;
}

export async function deleteJobApi(jobId) {
  return fetchJson(
    `${API_BASE}/downloads/${jobId}`,
    {
      method: 'DELETE',
      headers: { Accept: 'application/json' },
    },
    () => 'Failed to delete job'
  );
}

export async function cancelJobApi(jobId) {
  const data = await fetchJson(
    `${API_BASE}/downloads/${jobId}/cancel`,
    {
      method: 'POST',
      headers: { Accept: 'application/json' },
    },
    () => 'Failed to cancel job'
  );
  return data.data;
}

export async function retryJobApi(jobId) {
  const data = await fetchJson(
    `${API_BASE}/downloads/${jobId}/retry`,
    {
      method: 'POST',
      headers: { Accept: 'application/json' },
    },
    () => 'Failed to retry job'
  );
  return data.data;
}

export async function getPlaylistItemsApi(jobId) {
  const data = await fetchJson(
    `${API_BASE}/downloads/${jobId}/items`,
    { headers: { Accept: 'application/json' } },
    () => 'Failed to fetch playlist items'
  );
  return data.data || [];
}

/** URL helpers for direct downloads */
export function getDownloadFileUrl(jobId) {
  return `${API_BASE}/downloads/${jobId}/file`;
}

export function getArchiveUrl(jobId) {
  return `${API_BASE}/downloads/${jobId}/archive`;
}

/**
 * Creates an EventSource for live job progress updates.
 * Pass jobId for a specific job, or omit for the all-jobs wildcard stream.
 *
 * @param {string|null} jobId
 * @returns {EventSource}
 */
export function createJobEventSource(jobId = null) {
  const url = jobId ? `${API_BASE}/events/${jobId}` : `${API_BASE}/events`;
  return new EventSource(url);
}

