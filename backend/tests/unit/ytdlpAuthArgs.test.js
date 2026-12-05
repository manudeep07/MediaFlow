import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildYtdlpAuthArgs,
  buildVideoDownloadArgs,
} from '../../src/adapters/ytdlpAdapter.js';
import { getEnv } from '../../src/config/env.js';
import { logger } from '../../src/middleware/logger.js';

describe('buildYtdlpAuthArgs & env defaults', () => {
  const tempFiles = [];

  function makeTempCookiesFile() {
    const filePath = path.join(os.tmpdir(), `mf-cookies-${Date.now()}-${Math.random()}.txt`);
    fs.writeFileSync(filePath, '# Netscape HTTP Cookie File\n');
    tempFiles.push(filePath);
    return filePath;
  }

  afterEach(() => {
    while (tempFiles.length > 0) {
      const f = tempFiles.pop();
      try {
        if (fs.existsSync(f)) fs.unlinkSync(f);
      } catch (_) {}
    }
  });

  it('defaults YT_DLP_COOKIES_PATH and YT_DLP_JS_RUNTIME to empty strings', () => {
    const env = getEnv({});
    expect(env.YT_DLP_COOKIES_PATH).toBe('');
    expect(env.YT_DLP_JS_RUNTIME).toBe('');
  });

  it('returns [] by default when no cookies or runtime are configured', () => {
    expect(buildYtdlpAuthArgs()).toEqual([]);
    expect(buildYtdlpAuthArgs({ cookiesPath: '', jsRuntime: '' })).toEqual([]);
  });

  it('adds --cookies only when the cookies file exists on disk', () => {
    const missing = path.join(os.tmpdir(), `nonexistent-cookies-${Date.now()}.txt`);
    expect(buildYtdlpAuthArgs({ cookiesPath: missing })).toEqual([]);

    const existing = makeTempCookiesFile();
    expect(buildYtdlpAuthArgs({ cookiesPath: existing })).toEqual(['--cookies', existing]);
  });

  it('adds --js-runtimes only when jsRuntime is a non-empty string', () => {
    expect(buildYtdlpAuthArgs({ jsRuntime: '' })).toEqual([]);
    expect(buildYtdlpAuthArgs({ jsRuntime: '   ' })).toEqual([]);
    expect(buildYtdlpAuthArgs({ jsRuntime: 'node' })).toEqual(['--js-runtimes', 'node']);
  });

  it('omits --cookies and --js-runtimes from buildVideoDownloadArgs by default', () => {
    const url = 'https://archive.org/details/sample';
    const args = buildVideoDownloadArgs(url, '/tmp/raw_video.%(ext)s', {
      quality: '720p',
      ffmpegPath: 'ffmpeg',
    });

    expect(args).not.toContain('--cookies');
    expect(args).not.toContain('--js-runtimes');
    expect(args.slice(-2)).toEqual(['--', url]);
  });

  it('places configured auth args after --ignore-config while keeping -- and url last', () => {
    const url = 'https://archive.org/details/sample';
    const cookiesFile = makeTempCookiesFile();
    const args = buildVideoDownloadArgs(url, '/tmp/raw_video.%(ext)s', {
      quality: '720p',
      ffmpegPath: 'ffmpeg',
      cookiesPath: cookiesFile,
      jsRuntime: 'node:C:\\Program Files\\nodejs\\node.exe',
    });

    const ignoreIdx = args.indexOf('--ignore-config');
    const jsIdx = args.indexOf('--js-runtimes');
    const cookiesIdx = args.indexOf('--cookies');

    expect(ignoreIdx).toBeGreaterThan(-1);
    expect(jsIdx).toBeGreaterThan(ignoreIdx);
    expect(args[jsIdx + 1]).toBe('node:C:\\Program Files\\nodejs\\node.exe');
    expect(cookiesIdx).toBeGreaterThan(ignoreIdx);
    expect(args[cookiesIdx + 1]).toBe(cookiesFile);
    expect(args.slice(-2)).toEqual(['--', url]);
  });

  it('logs a missing-cookies warning only once per distinct path', () => {
    const warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const missingA = path.join(os.tmpdir(), `missing-once-a-${Date.now()}.txt`);
    const missingB = path.join(os.tmpdir(), `missing-once-b-${Date.now()}.txt`);

    try {
      buildYtdlpAuthArgs({ cookiesPath: missingA });
      buildYtdlpAuthArgs({ cookiesPath: missingA });
      buildYtdlpAuthArgs({ cookiesPath: missingA });
      expect(warnSpy).toHaveBeenCalledTimes(1);

      buildYtdlpAuthArgs({ cookiesPath: missingB });
      buildYtdlpAuthArgs({ cookiesPath: missingB });
      expect(warnSpy).toHaveBeenCalledTimes(2);
    } finally {
      warnSpy.mockRestore();
    }
  });
});
