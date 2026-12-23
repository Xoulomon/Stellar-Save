# Styles

This folder owns the application-level style concerns that cross-cut
individual components.

## Color tokens

Design tokens are defined in `../index.css`. Every token that carries a
colour value is audited for WCAG 2.1 AA compliance (≥ 4.5 : 1 for normal
text, ≥ 3 : 1 for UI components and large text).

### Fixes applied in issue #2035

| Token | Before | After | Worst-case contrast |
|---|---|---|---|
| `--color-success` (light) | `#10b981` | `#047857` | 4.96 : 1 on `--color-bg` |
| `--color-warning` (light) | `#f59e0b` | `#b45309` | 4.54 : 1 on `--color-bg` |

The two original values failed WCAG AA at 2.36 : 1 and 2.07 : 1
respectively. All other tokens in both light and dark themes already met
the 4.5 : 1 threshold.

Dark-theme equivalents (`#34d399`, `#fbbf24`) were already compliant and
are unchanged.

## Cleanup (issue #2028)

| Item | Before | After |
|---|---|---|
| `responsive.css` | Not imported anywhere; its `.responsive-*` classes and `--breakpoint-*` tokens had no users | Removed |
| `breakpoints.ts` (+ test) | Only referenced by its own test; duplicated `breakpoints` in `hooks/useMediaQuery.ts` (and disagreed on `sm`: 480 vs 640) | Removed; `hooks/useMediaQuery.ts` is the single source |
| `--space-1/2/3/4/6/8` in `index.css` | Defined, never referenced | Removed |
| `--radius-sm`, `--radius-xl` in `index.css` | Defined, never referenced | Removed |

## Responsive breakpoints (issue #2212)

Breakpoints are standardized in a single module — `breakpoints.css` in this
directory — which documents every pixel value used in `@media` queries across
the codebase. The standard values are:

| Token | Value | Typical target |
|---|---|---|
| `--bp-xs` | 480px | Small phones |
| `--bp-sm` | 640px | Landscape phones |
| `--bp-md` | 768px | Tablets |
| `--bp-lg` | 1024px | Desktops |
| `--bp-xl` | 1280px | Wide screens |
| `--bp-2xl` | 1536px | Extra-wide screens |

**Rules of thumb:**

1. **Always** prefer the closest standard value when writing a new `@media` query.
2. For **JS-based responsive logic**, import `breakpoints`, `up`, `down`,
   `between`, `only`, or `useMediaQuery` from `@/hooks/useMediaQuery`.
3. **Do not** add ad-hoc pixel values in CSS media queries — the breakpoint
   consistency test (`breakpoints.test.ts`) will reject them.
4. The `--bp-*` custom properties are defined for documentation and runtime
   CSS (e.g. `calc()`, `clamp()`), but CSS custom properties **cannot** be
   used inside `@media` queries themselves — always write the literal pixel
   value.
