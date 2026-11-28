// Shared loader for the curated bank in /content (source of truth).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CuratedItem } from '../supabase/functions/_shared/engine/index.ts';

export const CONTENT_DIR = join(import.meta.dirname, '..', 'content');

export function loadContent(dir = CONTENT_DIR): { file: string; item: CuratedItem }[] {
  const out: { file: string; item: CuratedItem }[] = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
    const data = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    if (!Array.isArray(data)) throw new Error(`${f}: must be a JSON array`);
    for (const item of data) out.push({ file: f, item });
  }
  return out;
}
