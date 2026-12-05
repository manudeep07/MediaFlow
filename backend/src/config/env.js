import { z } from 'zod';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '../../../');

if (process.env.NODE_ENV !== 'test' && !process.env.VITEST) {
  for (const envPath of [
    path.join(projectRoot, '.env'),
    path.join(projectRoot, 'backend', '.env'),
  ]) {
    try {
      process.loadEnvFile(envPath);
    } catch (err) {
      if (err?.code !== 'ENOENT') throw err;
    }
  }
}

export const envSchema = z.object({
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().positive().default(3000),
  FRONTEND_ORIGIN: z.string().default('http://localhost:5173'),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),

  // Security & Authentication
  COOKIE_SECURE: z
    .string()
    .transform((val) => val === 'true' || val === '1')
    .default('false'),
  API_KEY_ENABLED: z
    .string()
    .transform((val) => val === 'true' || val === '1')
    .default('false'),
  API_KEY: z.string().optional().default(''),

  // Allowed Domains (comma-separated list)
  ALLOWED_DOMAINS: z
    .string()
    .default('archive.org,commons.wikimedia.org,youtube.com,www.youtube.com,music.youtube.com')
    .transform((val) =>
      val
        .split(',')
        .map((d) => d.trim().toLowerCase())
        .filter(Boolean)
    ),

  // Storage & Paths
  STORAGE_DIR: z.string().default(path.join(projectRoot, 'data', 'downloads')),
  DB_PATH: z.string().default(path.join(projectRoot, 'data', 'mediaflow.db')),
  MAX_FILE_SIZE_MB: z.coerce.number().positive().default(1024),
  MAX_STORAGE_GB: z.coerce.number().positive().default(10),
  MIN_FREE_DISK_GB: z.coerce.number().nonnegative().default(2),
  FILE_TTL_HOURS: z.coerce.number().positive().default(24),
  JOB_RECORD_TTL_DAYS: z.coerce.number().int().positive().default(7),
  CLEANUP_INTERVAL_MINUTES: z.coerce.number().positive().default(30),

  // Job Engine Limits
  MAX_PLAYLIST_ITEMS: z.coerce.number().int().positive().default(100),
  MAX_CONCURRENT_JOBS: z.coerce.number().int().positive().default(2),
  MAX_CONCURRENT_INSPECTIONS: z.coerce.number().int().positive().default(3),
  MAX_QUEUED_JOBS: z.coerce.number().int().positive().default(50),
  MAX_JOBS_PER_USER: z.coerce.number().int().positive().default(3),
  MAX_SSE_PER_USER: z.coerce.number().int().positive().default(5),
  JOB_TIMEOUT_MINUTES: z.coerce.number().int().positive().default(120),
  HEALTH_DETAILS: z.string().optional().default(''),

  // External Executables
  YT_DLP_PATH: z.string().default('yt-dlp'),
  YT_DLP_COOKIES_PATH: z.string().default(''),
  YT_DLP_JS_RUNTIME: z.string().default(''),
  FFMPEG_PATH: z.string().default('ffmpeg'),
  FFPROBE_PATH: z.string().default('ffprobe'),
});

function resolveBinary(binaryName, fallback) {
  if (process.platform === 'win32' && fallback === binaryName) {
    const localAppData = process.env.LOCALAPPDATA || '';

    if (binaryName === 'yt-dlp') {
      const wingetYtdlp = path.join(
        localAppData,
        'Microsoft',
        'WinGet',
        'Packages',
        'yt-dlp.yt-dlp_Microsoft.Winget.Source_8wekyb3d8bbwe',
        'yt-dlp.exe'
      );

      if (fs.existsSync(wingetYtdlp)) return wingetYtdlp;
    }
  }

  return fallback;
}

let parsedEnv = null;

export function resetEnvCache() {
  parsedEnv = null;
}

export function getEnv(overrideEnv = process.env) {
  if (!parsedEnv || overrideEnv !== process.env) {
    const result = envSchema.safeParse(overrideEnv);

    if (!result.success) {
      const formatted = result.error.format();
      console.error('Invalid environment configuration:', formatted);
      throw new Error(`Environment validation failed: ${JSON.stringify(formatted)}`);
    }

    const data = result.data;
    data.YT_DLP_PATH = resolveBinary('yt-dlp', data.YT_DLP_PATH);
    parsedEnv = data;
  }

  return parsedEnv;
}