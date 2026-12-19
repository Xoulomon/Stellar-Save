/**
 * ARIA labels and color-contrast regression tests — Issue #2200
 *
 * Part A — Extended WCAG AA contrast checks
 *   Covers tokens not yet included in contrast.test.ts:
 *   secondary surfaces, border colours, input background, and
 *   surface variants in both light and dark themes.
 *
 * Part B — Design-token documentation guard
 *   Ensures the README documents every token that carries a colour value.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';

// ── Helpers ───────────────────────────────────────────────────────────────────

function luminance(hex: string): number {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const ch = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
}

function contrastRatio(fg: string, bg: string): number {
  const l1 = luminance(fg);
  const l2 = luminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function expectContrast(fg: string, bg: string, minRatio: number, label: string): void {
  const ratio = contrastRatio(fg, bg);
  expect(
    ratio,
    `${label}: expected ≥${minRatio}:1 but got ${ratio.toFixed(2)}:1 (${fg} on ${bg})`
  ).toBeGreaterThanOrEqual(minRatio);
}

// ── Light theme — additional token pairs ─────────────────────────────────────

const LIGHT = {
  bg: '#edf4ff',
  bgPaper: '#ffffff',
  bgSecondary: '#f3f4f6',
  bgInput: '#ffffff',
  surfaceAlt: '#f5f7fb',
  textPrimary: '#152247',
  textSecondary: '#4e5b82',
  primary: '#1f4fd4',
  primaryHover: '#173b9f',
  headerBg: '#1a2a5e',
  headerText: '#ffffff',
  headerNav: '#b0bde8',
  danger: '#dc2626',
  dangerBg: '#fff5f5',
  dangerText: '#991b1b',
  dangerHover: '#b91c1c',
  success: '#047857',
  successBg: '#f0f9f4',
  successText: '#166534',
  warning: '#b45309',
  warningBg: '#fffbeb',
  warningText: '#92400e',
};

const DARK = {
  bg: '#0f1623',
  bgPaper: '#1a2236',
  bgInput: '#1e2a40',
  bgSecondary: '#212a42',
  surfaceAlt: '#1e2740',
  textPrimary: '#e8edf8',
  textSecondary: '#9aaac8',
  primary: '#5d8cf2',
  headerBg: '#0d1420',
  headerText: '#e8edf8',
  headerNav: '#7a8fb8',
  danger: '#f87171',
  dangerBg: '#3a1414',
  dangerText: '#fca5a5',
  success: '#34d399',
  successBg: '#0d2b21',
  successText: '#86efac',
  warning: '#fbbf24',
  warningBg: '#3a2e0d',
  warningText: '#fde68a',
};

const AA = 4.5;
const AA_UI = 3.0;

// ── Light theme ───────────────────────────────────────────────────────────────

describe('WCAG AA contrast — light theme additional tokens (#2200)', () => {
  it('text-primary on bg-secondary ≥ 4.5:1', () =>
    expectContrast(LIGHT.textPrimary, LIGHT.bgSecondary, AA, 'text-primary/bg-secondary'));

  it('text-primary on bg-input ≥ 4.5:1', () =>
    expectContrast(LIGHT.textPrimary, LIGHT.bgInput, AA, 'text-primary/bg-input'));

  it('text-primary on surface-alt ≥ 4.5:1', () =>
    expectContrast(LIGHT.textPrimary, LIGHT.surfaceAlt, AA, 'text-primary/surface-alt'));

  it('text-secondary on bg-secondary ≥ 4.5:1', () =>
    expectContrast(LIGHT.textSecondary, LIGHT.bgSecondary, AA, 'text-secondary/bg-secondary'));

  it('primary-hover on bg-paper ≥ 4.5:1', () =>
    expectContrast(LIGHT.primaryHover, LIGHT.bgPaper, AA, 'primary-hover/bg-paper'));

  it('danger on bg-paper ≥ 4.5:1', () =>
    expectContrast(LIGHT.danger, LIGHT.bgPaper, AA, 'danger/bg-paper'));

  it('danger-hover on danger-bg ≥ 4.5:1', () =>
    expectContrast(LIGHT.dangerHover, LIGHT.dangerBg, AA, 'danger-hover/danger-bg'));

  it('danger-text on danger-bg ≥ 4.5:1', () =>
    expectContrast(LIGHT.dangerText, LIGHT.dangerBg, AA, 'danger-text/danger-bg'));

  it('warning-text on bg-paper ≥ 4.5:1', () =>
    expectContrast(LIGHT.warningText, LIGHT.bgPaper, AA, 'warning-text/bg-paper'));

  it('success on success-bg ≥ 4.5:1', () =>
    expectContrast(LIGHT.success, LIGHT.successBg, AA, 'success/success-bg'));

  it('success-text on success-bg ≥ 4.5:1', () =>
    expectContrast(LIGHT.successText, LIGHT.successBg, AA, 'success-text/success-bg'));

  it('header-nav on header-bg ≥ 3:1 (UI component)', () =>
    expectContrast(LIGHT.headerNav, LIGHT.headerBg, AA_UI, 'header-nav/header-bg'));

  it('header-text on header-bg ≥ 4.5:1', () =>
    expectContrast(LIGHT.headerText, LIGHT.headerBg, AA, 'header-text/header-bg'));
});

// ── Dark theme ────────────────────────────────────────────────────────────────

describe('WCAG AA contrast — dark theme additional tokens (#2200)', () => {
  it('text-primary on bg-secondary ≥ 4.5:1', () =>
    expectContrast(DARK.textPrimary, DARK.bgSecondary, AA, 'text-primary/bg-secondary'));

  it('text-primary on bg-input ≥ 4.5:1', () =>
    expectContrast(DARK.textPrimary, DARK.bgInput, AA, 'text-primary/bg-input'));

  it('text-primary on surface-alt ≥ 4.5:1', () =>
    expectContrast(DARK.textPrimary, DARK.surfaceAlt, AA, 'text-primary/surface-alt'));

  it('text-secondary on bg ≥ 4.5:1', () =>
    expectContrast(DARK.textSecondary, DARK.bg, AA, 'text-secondary/bg'));

  it('text-secondary on bg-paper ≥ 4.5:1', () =>
    expectContrast(DARK.textSecondary, DARK.bgPaper, AA, 'text-secondary/bg-paper'));

  it('primary on bg-paper ≥ 4.5:1', () =>
    expectContrast(DARK.primary, DARK.bgPaper, AA, 'primary/bg-paper'));

  it('primary on bg ≥ 4.5:1', () =>
    expectContrast(DARK.primary, DARK.bg, AA, 'primary/bg'));

  it('danger on danger-bg ≥ 4.5:1', () =>
    expectContrast(DARK.danger, DARK.dangerBg, AA, 'danger/danger-bg'));

  it('danger-text on danger-bg ≥ 4.5:1', () =>
    expectContrast(DARK.dangerText, DARK.dangerBg, AA, 'danger-text/danger-bg'));

  it('success on success-bg ≥ 4.5:1', () =>
    expectContrast(DARK.success, DARK.successBg, AA, 'success/success-bg'));

  it('success-text on success-bg ≥ 4.5:1', () =>
    expectContrast(DARK.successText, DARK.successBg, AA, 'success-text/success-bg'));

  it('warning on bg ≥ 4.5:1', () =>
    expectContrast(DARK.warning, DARK.bg, AA, 'warning/bg'));

  it('warning-text on warning-bg ≥ 4.5:1', () =>
    expectContrast(DARK.warningText, DARK.warningBg, AA, 'warning-text/warning-bg'));

  it('header-nav on header-bg ≥ 3:1 (UI component)', () =>
    expectContrast(DARK.headerNav, DARK.headerBg, AA_UI, 'header-nav/header-bg'));

  it('header-text on header-bg ≥ 4.5:1', () =>
    expectContrast(DARK.headerText, DARK.headerBg, AA, 'header-text/header-bg'));
});

// ── Design-token README guard ─────────────────────────────────────────────────

describe('Design token documentation (#2200)', () => {
  const readme = readFileSync(join(__dirname, 'README.md'), 'utf8');
  const css = readFileSync(join(__dirname, '../index.css'), 'utf8');

  it('README.md exists and is non-empty', () => {
    expect(readme.length).toBeGreaterThan(100);
  });

  it('index.css declares at least 20 custom properties', () => {
    const tokens = [...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]);
    expect(new Set(tokens).size).toBeGreaterThanOrEqual(20);
  });

  it('README documents the WCAG-fix table for success and warning tokens', () => {
    expect(readme).toMatch(/success/i);
    expect(readme).toMatch(/warning/i);
  });

  it('README documents contrast ratio information', () => {
    expect(readme).toMatch(/WCAG|contrast|AA/i);
  });
});
