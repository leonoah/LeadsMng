import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Moves a folder from its pre-flattening location (inside server/) to the new one.
 * If the new folder already exists (for example from a failed start), it is kept as a backup.
 */
export function migrateLegacyDir(from, to) {
  try {
    if (!fs.existsSync(from) || path.resolve(from) === path.resolve(to)) return;
    if (fs.existsSync(to)) fs.renameSync(to, `${to}.backup-${Date.now()}`);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.renameSync(from, to);
    console.log(`[setup] moved ${from} -> ${to}`);
  } catch (err) {
    console.warn(`[setup] could not move ${from} -> ${to}:`, err.message);
  }
}

export const DATA_DIR = process.env.DATA_DIR || path.resolve(__dirname, '..', 'data');
if (!process.env.DATA_DIR) migrateLegacyDir(path.resolve(__dirname, 'data'), DATA_DIR);
fs.mkdirSync(DATA_DIR, { recursive: true });
