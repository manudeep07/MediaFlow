import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getEnv } from '../config/env.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let db = null;

export function initDatabase(customPath = null) {
  if (db) return db;

  const env = getEnv();
  const dbPath = customPath || env.DB_PATH;
  const dbDir = path.dirname(dbPath);

  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }

  db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  const schemaPath = path.join(__dirname, 'schema.sql');
  const schema = fs.readFileSync(schemaPath, 'utf8');
  db.exec(schema);

  const columns = db.prepare('PRAGMA table_info(jobs)').all();
  if (!columns.some((col) => col.name === 'owner_id')) {
    db.exec('ALTER TABLE jobs ADD COLUMN owner_id TEXT');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_jobs_owner ON jobs(owner_id, created_at)');

  return db;
}

export function getDatabase() {
  if (!db) {
    return initDatabase();
  }
  return db;
}

export function closeDatabase() {
  if (db) {
    db.close();
    db = null;
  }
}
