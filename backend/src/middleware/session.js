import crypto from 'node:crypto';
import { getEnv } from '../config/env.js';

const VALID_SESSION_ID = /^[a-f0-9]{32}$/;

function parseCookieHeader(cookieHeader) {
  const cookies = Object.create(null);
  if (!cookieHeader || typeof cookieHeader !== 'string') {
    return cookies;
  }

  for (const part of cookieHeader.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex === -1) continue;

    const name = part.slice(0, eqIndex).trim();
    const rawValue = part.slice(eqIndex + 1).trim();
    if (!name) continue;

    try {
      cookies[name] = decodeURIComponent(rawValue);
    } catch {
      cookies[name] = rawValue;
    }
  }

  return cookies;
}

export function getValidSessionId(req) {
  const cookies = parseCookieHeader(req.headers.cookie);
  const existingSid = cookies.mf_sid;

  if (typeof existingSid === 'string' && VALID_SESSION_ID.test(existingSid)) {
    return existingSid;
  }

  return null;
}

export function requireExistingSession(req, res, next) {
  const existingSid = getValidSessionId(req);
  if (!existingSid) {
    return res.status(401).json({
      success: false,
      error: {
        code: 'NO_SESSION',
        message: 'Session not established yet',
      },
    });
  }

  req.ownerId = existingSid;
  return next();
}

export function sessionMiddleware(req, res, next) {
  const existingSid = getValidSessionId(req);
  if (existingSid) {
    req.ownerId = existingSid;
    return next();
  }

  const newSid = crypto.randomBytes(16).toString('hex');
  const env = getEnv();
  let cookieValue = `mf_sid=${newSid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000`;
  if (env.COOKIE_SECURE) {
    cookieValue += '; Secure';
  }

  res.append('Set-Cookie', cookieValue);
  req.ownerId = newSid;
  return next();
}
