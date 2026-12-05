/**
 * Formats an RFC 5987 / RFC 6266 Content-Disposition header with an ASCII fallback
 * and UTF-8 percent-encoded filename*.
 */
export function formatContentDisposition(filename) {
  const safeName = String(filename || 'download').replace(/[\r\n]/g, '_');
  const asciiFallback = safeName
    .replace(/[^\x20-\x7E]/g, '_')
    .replace(/["\\]/g, '_');
  const encoded = encodeURIComponent(safeName);
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

/**
 * Strictly parses a single HTTP Range header (`bytes=start-end` or `bytes=-suffix`).
 * Returns `{ start, end }` or `null` if invalid or unsatisfiable.
 */
export function parseByteRange(rangeHeader, fileSize) {
  if (!rangeHeader || typeof rangeHeader !== 'string' || fileSize <= 0) {
    return null;
  }

  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
  if (!match) {
    return null;
  }

  const [, startStr, endStr] = match;
  if (startStr === '' && endStr === '') {
    return null;
  }

  if (startStr === '') {
    const suffixLength = Number(endStr);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) {
      return null;
    }
    const start = Math.max(0, fileSize - suffixLength);
    return { start, end: fileSize - 1 };
  }

  const start = Number(startStr);
  if (!Number.isSafeInteger(start) || start < 0 || start >= fileSize) {
    return null;
  }

  if (endStr === '') {
    return { start, end: fileSize - 1 };
  }

  const end = Number(endStr);
  if (!Number.isSafeInteger(end) || end < start) {
    return null;
  }

  return { start, end: Math.min(end, fileSize - 1) };
}
