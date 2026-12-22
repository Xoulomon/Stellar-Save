import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..');
const ALLOWED = new Set(['lib/logger.ts']);
const SKIP_DIR = /(^|\/)(test|mocks|__mocks__|__tests__|generated)(\/|$)/;
const TEST_FILE = /\.(test|spec)\.[tj]sx?$/;

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const rel = relative(SRC, full);
    if (statSync(full).isDirectory()) {
      if (!SKIP_DIR.test(rel)) walk(full, out);
    } else if (/\.[tj]sx?$/.test(name) && !TEST_FILE.test(name) && !name.endsWith('.d.ts')) {
      out.push(rel);
    }
  }
  return out;
}

describe('production code does not call console directly', () => {
  it('routes all output through lib/logger', () => {
    const offenders = walk(SRC)
      .filter((f) => !ALLOWED.has(f))
      .filter((f) =>
        /\bconsole\s*\.\s*\w+|\(\s*console\.\w+\s*\)/.test(readFileSync(join(SRC, f), 'utf8'))
      );
    expect(offenders).toEqual([]);
  });
});
