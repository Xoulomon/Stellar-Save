import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '../..');
const PUBLIC = join(ROOT, 'public');
const SRC = join(ROOT, 'src');
const MAX_PUBLIC_ASSET_BYTES = 50 * 1024;

function walk(dir: string, filter: (f: string) => boolean, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name !== 'node_modules') walk(full, filter, out);
    } else if (filter(full)) out.push(full);
  }
  return out;
}

describe('static asset optimisation', () => {
  it('serves raster images from public/ only as WebP (or vector SVG)', () => {
    const rasters = walk(PUBLIC, (f) => /\.(png|jpe?g|gif|bmp)$/i.test(f)).map((f) =>
      relative(PUBLIC, f)
    );
    expect(rasters).toEqual([]);
  });

  it('keeps every public/ image under the size budget', () => {
    const oversized = walk(PUBLIC, (f) => ['.svg', '.webp'].includes(extname(f))).filter(
      (f) => statSync(f).size > MAX_PUBLIC_ASSET_BYTES
    );
    expect(oversized.map((f) => relative(PUBLIC, f))).toEqual([]);
  });

  it('lazy-loads every raw <img> in production components', () => {
    const offenders = walk(
      SRC,
      (f) => f.endsWith('.tsx') && !/\.(test|spec)\.tsx$/.test(f) && !f.includes('/test/')
    ).flatMap((f) => {
      const text = readFileSync(f, 'utf8');
      const tags = text.match(/^[^*\n]*<img\b[\s\S]*?\/>/gm) ?? [];
      // OptimizedImage forwards `loading` via props/defaults; QR codes are above the fold.
      return tags
        .filter((tag) => !/loading=|\{\.\.\.imgProps\}/.test(tag))
        .map(() => relative(SRC, f));
    });
    expect(offenders).toEqual([]);
  });
});
