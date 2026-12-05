import { describe, it, expect } from 'vitest';
import {
  buildVideoDownloadArgs,
  createProgressHandler,
} from '../../src/adapters/ytdlpAdapter.js';
import {
  pickDownloadedVideoFile,
  computeVideoDownloadProgress,
  createProgressMapper,
} from '../../src/services/jobManager.js';
import { validateSafeUrl } from '../../src/middleware/ssrf.js';

describe('buildVideoDownloadArgs', () => {
  const url = 'https://archive.org/details/sample';
  const out = '/tmp/job/raw_video.%(ext)s';

  it('omits --ffmpeg-location when ffmpegPath is a bare command name', () => {
    const args = buildVideoDownloadArgs(url, out, {
      quality: '720p',
      ffmpegPath: 'ffmpeg',
    });

    expect(args).not.toContain('--ffmpeg-location');
    expect(args.slice(-2)).toEqual(['--', url]);
  });

  it('includes --ffmpeg-location for POSIX paths', () => {
    const args = buildVideoDownloadArgs(url, out, {
      quality: '1080p',
      ffmpegPath: '/usr/bin/ffmpeg',
    });

    const idx = args.indexOf('--ffmpeg-location');
    expect(idx).toBeGreaterThan(-1);
    expect(args[idx + 1]).toBe('/usr/bin/ffmpeg');
    expect(args.slice(-2)).toEqual(['--', url]);
  });

  it('includes --ffmpeg-location for Windows backslash paths', () => {
    const winPath = 'C:\\tools\\ffmpeg\\bin\\ffmpeg.exe';
    const args = buildVideoDownloadArgs(url, out, {
      quality: 'best',
      ffmpegPath: winPath,
    });

    const idx = args.indexOf('--ffmpeg-location');
    expect(idx).toBeGreaterThan(-1);
    expect(args[idx + 1]).toBe(winPath);
    expect(args.slice(-2)).toEqual(['--', url]);
  });

  it('always keeps required flags and places -- and url last', () => {
    const args = buildVideoDownloadArgs(url, out, {
      quality: '720p',
      ffmpegPath: 'ffmpeg',
    });

    expect(args).toContain('-f');
    expect(args).toContain('--no-playlist');
    expect(args).toContain('--no-exec');
    expect(args).toContain('--ignore-config');
    expect(args).toContain('--socket-timeout');
    expect(args).toContain('--merge-output-format');
    expect(args).toContain('mp4');
    expect(args).toContain('-o');
    expect(args).toContain(out);
    expect(args).toContain('--newline');
    expect(args.at(-2)).toBe('--');
    expect(args.at(-1)).toBe(url);
  });
});

describe('pickDownloadedVideoFile', () => {
  it('returns the single matching file', () => {
    expect(pickDownloadedVideoFile(['other.txt', 'raw_video.mp4'], 'raw_video.'))
      .toBe('raw_video.mp4');
  });

  it('throws when zero files match the prefix', () => {
    expect(() => pickDownloadedVideoFile(['other.txt'], 'raw_video.')).toThrow();
  });

  it('throws the not-merged error when multiple unmerged files match', () => {
    expect(() =>
      pickDownloadedVideoFile(['raw_video.fv720.mp4', 'raw_video.fa1.m4a'], 'raw_video.')
    ).toThrow(
      'Video and audio streams were not merged. Check that ffmpeg is installed and FFMPEG_PATH is correct.'
    );
  });
});

describe('Two-stream progress parsing and monotonic mapping', () => {
  it('tracks 1-based stream numbers from [download] Destination lines and keeps written progress non-decreasing', () => {
    const events = [];
    const handler = createProgressHandler((progress) => events.push(progress));

    const lines = [
      '[download] Destination: /tmp/raw_video.fv720.mp4',
      '[download]   0.0% of 10.00MiB at  1.00MiB/s ETA 00:10',
      '[download]   1.0% of 10.00MiB at  1.00MiB/s ETA 00:09',
      '[download]  25.0% of 10.00MiB at  2.00MiB/s ETA 00:04',
      '[download]  50.0% of 10.00MiB at  2.00MiB/s ETA 00:02',
      '[download] 100.0% of 10.00MiB at  2.00MiB/s ETA 00:00',
      '[download] Destination: /tmp/raw_video.fa1.m4a',
      '[download]   0.0% of  2.00MiB at  1.00MiB/s ETA 00:02',
      '[download]  10.0% of  2.00MiB at  1.00MiB/s ETA 00:02',
      '[download]  50.0% of  2.00MiB at  1.00MiB/s ETA 00:01',
      '[download] 100.0% of  2.00MiB at  1.00MiB/s ETA 00:00',
    ].join('\n');

    handler(Buffer.from(lines));

    expect(events.filter((e) => e.stream === 1)).toHaveLength(5);
    expect(events.filter((e) => e.stream === 2)).toHaveLength(4);

    const mapper = createProgressMapper({ initial: 5, video: true });
    const written = [5];
    for (const ev of events) {
      const next = mapper(ev);
      if (next !== null) written.push(next);
    }
    written.push(88, 100);

    for (let i = 1; i < written.length; i++) {
      expect(written[i]).toBeGreaterThanOrEqual(written[i - 1]);
    }
    expect(written[0]).toBe(5);
    expect(written.at(-1)).toBe(100);
    expect(computeVideoDownloadProgress(100, 1)).toBe(68);
    expect(computeVideoDownloadProgress(0, 2)).toBe(68);
    expect(computeVideoDownloadProgress(100, 2)).toBe(85);
  });

  it('never decreases audio progress below initial 5%', () => {
    const mapper = createProgressMapper({ initial: 5, video: false });
    const written = [5];
    for (const pct of [1, 4, 10, 50, 100]) {
      written.push(mapper({ percent: pct, stream: 1 }));
    }
    for (let i = 1; i < written.length; i++) {
      expect(written[i]).toBeGreaterThanOrEqual(written[i - 1]);
    }
    expect(written).toEqual([5, 5, 5, 9, 43, 85]);
  });
});

describe('Offline DNS mock in tests/setup.js', () => {
  it('resolves allowed domains via mocked DNS without network access', async () => {
    const result = await validateSafeUrl('https://archive.org/details/sample', ['archive.org']);
    expect(result.isValid).toBe(true);
    expect(result.resolvedAddresses).toEqual(['93.184.216.34']);
  });
});
