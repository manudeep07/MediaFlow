const FALLBACK_ERROR_MESSAGE = 'Something went wrong. Please try again.';

export const ERROR_MESSAGES = {
  SSRF_OR_DOMAIN_VALIDATION_ERROR: "This link isn't supported. Try a link from a supported site.",
  VALIDATION_ERROR: 'Please enter a valid link and check your options.',
  RATE_LIMIT_EXCEEDED: 'Too many requests. Please wait a moment.',
  QUEUE_FULL: "We're busy right now. Please try again shortly.",
  TOO_MANY_JOBS: 'You already have several downloads running. Wait for one to finish.',
  STORAGE_FULL: 'Downloads are temporarily unavailable. Please try again later.',
  INSPECT_BUSY: "We're checking several links right now. Please try again in a moment.",
  MEDIA_INSPECTION_FAILED: 'Could not load details for this link. Check the link and try again.',
  FILE_EXPIRED: 'This file has expired.',
  JOB_NOT_FOUND: 'This download could not be found.',
  FILE_NOT_FOUND_ON_DISK: 'This file is no longer available.',
  JOB_NOT_COMPLETED: 'This download is not ready yet.',
  JOB_NOT_READY: 'This download is not ready yet.',
  NOT_A_PLAYLIST_JOB: 'Playlist items are not available for this download.',
  NO_FILES_TO_ZIP: 'No ready files are available to pack.',
  ARCHIVE_STREAM_ERROR: 'Could not pack the files. Please try again.',
  INVALID_STATE: "That action isn't available right now.",
  NO_SESSION: 'Your session expired. Refreshing your download list.',
  SSE_LIMIT: 'Too many open tabs for live updates.',
  JOB_CREATION_FAILED: FALLBACK_ERROR_MESSAGE,
  CANCEL_ERROR: FALLBACK_ERROR_MESSAGE,
  RETRY_ERROR: FALLBACK_ERROR_MESSAGE,
  NOT_FOUND: FALLBACK_ERROR_MESSAGE,
};

export function getFriendlyErrorMessage(err) {
  const code = err?.code;
  if (code && ERROR_MESSAGES[code]) {
    return ERROR_MESSAGES[code];
  }
  return FALLBACK_ERROR_MESSAGE;
}

export function getSafeJobErrorMessage(job) {
  if (!job) return null;
  if (job.state === 'expired') {
    return 'This file has expired.';
  }
  if (!job.error_message) return null;

  const msg = String(job.error_message);
  if (msg === 'Job exceeded the time limit') {
    return 'This download took too long and was stopped.';
  }
  if (msg === 'File exceeds the size limit') {
    return 'This file exceeds the maximum allowed size.';
  }
  if (msg === 'Job cancelled by user') {
    return 'Download cancelled.';
  }
  if (msg === 'All playlist items failed to download') {
    return 'None of the items in this playlist could be downloaded.';
  }
  if (/^\d+ of \d+ items failed$/.test(msg)) {
    return `${msg}.`;
  }
  if (msg.startsWith('Video and audio streams were not merged')) {
    return 'Could not finish processing this video. Please try again.';
  }
  if (job.state === 'failed') {
    return FALLBACK_ERROR_MESSAGE;
  }
  return null;
}
