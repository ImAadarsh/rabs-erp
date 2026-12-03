import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { AppDataSource } from '../config/data-source.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function main() {
  await AppDataSource.initialize();
  const sql = fs.readFileSync(path.join(__dirname, '../../migrations/023_storefront_delivery.sql'), 'utf8');
  const statements = sql
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);

  for (const stmt of statements) {
    try {
      await AppDataSource.query(stmt);
      console.log('OK:', stmt.slice(0, 80).replace(/\s+/g, ' '));
    } catch (e: any) {
      const msg = String(e?.message || e);
      const code = String(e?.code || '');
      const errno = String(e?.errno || '');
      if (msg.includes('Duplicate') || code === 'ER_DUP_FIELDNAME' || code === 'ER_DUP_KEYNAME' || errno === '1060' || errno === '1061' || msg.includes('already exists')) {
        console.log('SKIP (exists):', stmt.slice(0, 60).replace(/\s+/g, ' '));
      } else {
        throw e;
      }
    }
  }
  await AppDataSource.destroy();
  console.log('Migration 023 done');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
