/**
 * Breakpoint consistency tests — Issue #2212
 *
 * Verifies that every CSS `@media` query in the frontend source uses one
 * of the standard breakpoint values, so there are no ad-hoc breakpoints
 * that could cause unexpected layout behaviour.
 *
 * Standard breakpoints (px): 480, 640, 768, 1024, 1280, 1536
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..');

/** Pixel values considered standard layout breakpoints. */
const STANDARD_BPS = new Set([480, 640, 768, 1024, 1280, 1536]);

/**
 * Walk a directory tree and return paths of all `.css` files (excluding
 * `node_modules` and test files).
 */
function collectCssFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (name === 'node_modules' || name.startsWith('.')) continue;
    if (statSync(p).isDirectory()) collectCssFiles(p, out);
    else if (p.endsWith('.css') && !p.endsWith('.test.css')) out.push(p);
  }
  return out;
}

/**
 * Extract all pixel-based `@media` query dimensions from a CSS source.
 * Returns the list of pixel numbers found (e.g. `[480, 768]`).
 */
function extractMediaQueryPxValues(css: string): number[] {
  const values: number[] = [];
  // Match @media (...) blocks and extract px values
  const mediaBlocks = css.matchAll(/@media\s*\([^)]*\)/g);
  for (const block of mediaBlocks) {
    const pxMatches = block[0].matchAll(/(\d+)px/g);
    for (const m of pxMatches) {
      values.push(Number(m[1]));
    }
  }
  return values;
}

describe('CSS breakpoint consistency (#2212)', () => {
  const cssFiles = collectCssFiles(SRC);

  it('finds CSS files to inspect', () => {
    expect(cssFiles.length).toBeGreaterThan(0);
  });

  it.each(cssFiles)('uses only standard breakpoint values in %s', (filePath) => {
    const css = readFileSync(filePath, 'utf8');
    const pxValues = extractMediaQueryPxValues(css);
    const nonStandard = pxValues.filter((v) => !STANDARD_BPS.has(v));

    expect(
      nonStandard,
      `Non-standard breakpoint px values found: ${[...new Set(nonStandard)].join(', ')}. ` +
        `Standard values are: ${[...STANDARD_BPS].sort((a, b) => a - b).join(', ')}px`
    ).toEqual([]);
  });

  it('breakpoints.css documents every standard breakpoint', () => {
    const css = readFileSync(join(__dirname, 'breakpoints.css'), 'utf8');
    for (const bp of STANDARD_BPS) {
      expect(css).toMatch(String(bp));
    }
  });

  it('breakpoints.css defines --bp-* custom properties for each standard value', () => {
    const css = readFileSync(join(__dirname, 'breakpoints.css'), 'utf8');
    const expected = new Set([
      '--bp-xs: 480px',
      '--bp-sm: 640px',
      '--bp-md: 768px',
      '--bp-lg: 1024px',
      '--bp-xl: 1280px',
      '--bp-2xl: 1536px',
    ]);
    for (const decl of expected) {
      expect(css).toMatch(decl);
    }
  });
});