import os from 'os';
import path from 'path';
import { isDemoReadOnly } from './demo-mode';

/**
 * Default SQLite file. SQLITE_DB_PATH always wins. In DEMO_READ_ONLY mode the default
 * moves to the OS temp folder, the only writable place on Vercel, so read routes can
 * open (and create) an empty database instead of failing on a read-only disk.
 */
export function defaultSqlitePath(): string {
  const configured = process.env.SQLITE_DB_PATH?.trim();
  if (configured) return configured;
  if (isDemoReadOnly()) return path.join(os.tmpdir(), 'metacampus.db');
  return path.join(process.cwd(), 'data', 'metacampus.db');
}
