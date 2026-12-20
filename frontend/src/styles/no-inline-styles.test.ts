/**
 * Inline-style regression guard — Issue #2202
 *
 * Ensures the components migrated in #2202 no longer contain hardcoded colour
 * values or structural inline styles. Any regression (re-introduction of an
 * inline style) will be caught here before it reaches CI.
 *
 * We check the raw TypeScript source; this is simpler and more reliable than
 * rendering the components because it catches dead-code paths too.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';

const SRC = join(__dirname, '../components');

function readComponent(relPath: string): string {
  return readFileSync(join(SRC, relPath), 'utf8');
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Returns all `style={{ ... }}` occurrences in a source string.
 * We allow `style={{ maxHeight }}` (dynamic, not a colour) and
 * `style={{ accentColor: 'var(--color-primary)' }}` (token-based).
 * We DISALLOW hardcoded hex/named colours and px sizes that should be in CSS.
 */
function findForbiddenInlineStyles(src: string): string[] {
  const forbidden: string[] = [];
  // Match style={{ ... }} blocks (single-line, non-greedy)
  const matches = src.matchAll(/style=\{\{([^}]+)\}\}/g);
  for (const match of matches) {
    const content = match[1];
    // Allow purely dynamic references like maxHeight or token vars
    const isForbidden =
      /#[0-9a-fA-F]{3,6}/.test(content) || // hex colour
      /:\s*['"](?:green|red|blue|gray|grey|white|black)\b/.test(content) || // named colour
      /fontSize:\s*\d+/.test(content) || // hardcoded font size (number)
      /margin:\s*['"][\d\s]+(?:px|rem)/.test(content) || // hardcoded margin
      /padding:\s*['"][\d\s]+(?:px|rem)/.test(content); // hardcoded padding

    if (isForbidden) {
      forbidden.push(match[0]);
    }
  }
  return forbidden;
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('No forbidden inline styles in migrated components (#2202)', () => {
  it('BadgeGallery.tsx has no hardcoded colour/size inline styles', () => {
    const src = readComponent('BadgeGallery.tsx');
    expect(findForbiddenInlineStyles(src)).toEqual([]);
  });

  it('JoinGroupButton.tsx has no hardcoded colour/size inline styles', () => {
    const src = readComponent('JoinGroupButton.tsx');
    expect(findForbiddenInlineStyles(src)).toEqual([]);
  });

  it('ContributionSuccessModal.tsx has no hardcoded colour/size inline styles', () => {
    const src = readComponent('ContributionSuccessModal.tsx');
    expect(findForbiddenInlineStyles(src)).toEqual([]);
  });
});

// ── Token usage guard ─────────────────────────────────────────────────────────

describe('Design token consistency (#2202)', () => {
  it('JoinGroupButton.css uses only var(--color-*) for colours', () => {
    const css = readFileSync(join(SRC, 'JoinGroupButton.css'), 'utf8');
    // No raw hex colours should appear
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,6}/);
  });

  it('BadgeGallery.css heading and error rules use token vars', () => {
    const css = readFileSync(join(SRC, 'BadgeGallery.css'), 'utf8');
    expect(css).toMatch(/--color-danger/);
    expect(css).toMatch(/--color-text-primary/);
  });

  it('STYLING.md documents the styling approach', () => {
    const md = readFileSync(join(__dirname, '../STYLING.md'), 'utf8');
    expect(md.length).toBeGreaterThan(200);
    expect(md).toMatch(/design token/i);
    expect(md).toMatch(/inline/i);
  });
});
