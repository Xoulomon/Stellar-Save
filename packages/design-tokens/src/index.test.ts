import { describe, expect, expectTypeOf, it } from 'vitest';

import {
  breakpoints,
  colors,
  radius,
  resolveToken,
  spacing,
  toCssVariables,
  tokens,
  typography,
  type BreakpointTokens,
  type ColorTokens,
  type DesignTokens,
  type RadiusTokens,
  type SpacingTokens,
  type TokenGroup,
  type TypographyTokens,
} from './index';

describe('@repo/design-tokens', () => {
  describe('token exports', () => {
    it('exposes all core token groups and binds them on the root tokens object', () => {
      expect(tokens.color).toBe(colors);
      expect(tokens.spacing).toBe(spacing);
      expect(tokens.radius).toBe(radius);
      expect(tokens.typography).toBe(typography);
      expect(tokens.breakpoint).toBe(breakpoints);
    });

    it('uses valid hex values for every color token', () => {
      for (const value of Object.values(colors)) {
        expect(value).toMatch(/^#[0-9a-f]{6}$/i);
      }
    });

    it('uses monotonically increasing spacing and breakpoint scales', () => {
      const pxValues = [spacing.xs, spacing.sm, spacing.md, spacing.lg, spacing.xl].map((v) =>
        parseInt(v, 10)
      );
      for (let i = 1; i < pxValues.length; i++) {
        expect(pxValues[i]).toBeGreaterThan(pxValues[i - 1]);
      }

      const bpValues = [breakpoints.xs, breakpoints.sm, breakpoints.md, breakpoints.lg, breakpoints.xl, breakpoints['2xl']];
      for (let i = 1; i < bpValues.length; i++) {
        expect(bpValues[i]).toBeGreaterThan(bpValues[i - 1]);
      }
    });
  });

  describe('resolveToken', () => {
    it('resolves valid dotted paths across every token group', () => {
      expect(resolveToken('color.primary')).toBe(colors.primary);
      expect(resolveToken('color.danger')).toBe(colors.danger);
      expect(resolveToken('spacing.md')).toBe(spacing.md);
      expect(resolveToken('radius.full')).toBe(radius.full);
      expect(resolveToken('typography.fontWeightBold')).toBe(typography.fontWeightBold);
      expect(resolveToken('typography.lineHeight')).toBe(typography.lineHeight);
      expect(resolveToken('breakpoint.xs')).toBe(breakpoints.xs);
      expect(resolveToken('breakpoint.lg')).toBe(breakpoints.lg);
      expect(resolveToken('breakpoint.2xl')).toBe(breakpoints['2xl']);
    });

    it('throws on empty or non-string paths', () => {
      expect(() => resolveToken('')).toThrow('path must be a non-empty string');
      expect(() => resolveToken(null as unknown as string)).toThrow(
        'path must be a non-empty string'
      );
      expect(() => resolveToken(undefined as unknown as string)).toThrow(
        'path must be a non-empty string'
      );
    });

    it('throws on overly nested paths', () => {
      expect(() => resolveToken('color.primary.hover')).toThrow('unsupported nested path');
      expect(() => resolveToken('color..primary')).toThrow('unsupported nested path');
    });

    it('throws on unknown token groups and prototype properties', () => {
      expect(() => resolveToken('unknown.primary')).toThrow('unknown token group "unknown"');
      expect(() => resolveToken('toString.value')).toThrow('unknown token group "toString"');
      expect(() => resolveToken('constructor.name')).toThrow('unknown token group "constructor"');
    });

    it('throws on missing keys or unknown keys within a valid group', () => {
      expect(() => resolveToken('color')).toThrow('unknown token "color"');
      expect(() => resolveToken('color.doesNotExist')).toThrow(
        'unknown token "color.doesNotExist"'
      );
      expect(() => resolveToken('color.toString')).toThrow('unknown token "color.toString"');
    });
  });

  describe('toCssVariables', () => {
    it('emits CSS custom properties for every token in every group', () => {
      const vars = toCssVariables();

      expect(vars['--color-background']).toBe(colors.background);
      expect(vars['--color-primary']).toBe(colors.primary);
      expect(vars['--spacing-md']).toBe(spacing.md);
      expect(vars['--radius-full']).toBe(radius.full);
      expect(vars['--typography-fontWeightBold']).toBe(String(typography.fontWeightBold));
      expect(vars['--typography-lineHeight']).toBe(String(typography.lineHeight));
      expect(vars['--breakpoint-xs']).toBe(String(breakpoints.xs));
      expect(vars['--breakpoint-xl']).toBe(String(breakpoints.xl));
      expect(vars['--breakpoint-2xl']).toBe(String(breakpoints['2xl']));

      const expectedCount =
        Object.keys(colors).length +
        Object.keys(spacing).length +
        Object.keys(radius).length +
        Object.keys(typography).length +
        Object.keys(breakpoints).length;
      expect(Object.keys(vars)).toHaveLength(expectedCount);
    });

    it('returns a fresh object on every call so callers cannot mutate shared state', () => {
      const first = toCssVariables();
      first['--color-primary'] = '#000000';
      const second = toCssVariables();
      expect(second['--color-primary']).toBe(colors.primary);
    });
  });

  describe('type contracts', () => {
    it('exposes strongly typed token structures and helper signatures', () => {
      expectTypeOf(colors).toEqualTypeOf<ColorTokens>();
      expectTypeOf(spacing).toEqualTypeOf<SpacingTokens>();
      expectTypeOf(radius).toEqualTypeOf<RadiusTokens>();
      expectTypeOf(typography).toEqualTypeOf<TypographyTokens>();
      expectTypeOf(breakpoints).toEqualTypeOf<BreakpointTokens>();
      expectTypeOf(tokens).toEqualTypeOf<DesignTokens>();
      expectTypeOf<TokenGroup>().toEqualTypeOf<
        'color' | 'spacing' | 'radius' | 'typography' | 'breakpoint'
      >();
      expectTypeOf(resolveToken).returns.toEqualTypeOf<string | number>();
      expectTypeOf(toCssVariables).returns.toEqualTypeOf<Record<string, string>>();
    });
  });
});