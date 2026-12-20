# Styling approach — Issue #2202

## Decision: CSS Modules-compatible plain CSS with design tokens

After auditing the codebase, **plain CSS files co-located with components** (e.g. `Button.css`,
`Input.css`) is the established pattern and matches ~95 % of existing component styles. This
approach is retained and enforced. CSS Modules or Tailwind are not introduced to avoid a
large-scale churn; the goal is consistency, not framework migration.

### Rules

1. **No hardcoded colour values** in component files. Use `--color-*` tokens from `src/index.css`.
2. **No inline `style=` props** for colours, font-sizes, spacing, or border-radii. Use CSS classes.
3. **Co-locate CSS** — every component with non-trivial styles gets a `.css` file in the same
   directory (e.g. `Button.tsx` → `Button.css`).
4. **Design tokens only** — `--color-*`, `--radius-*`. Do not define new ad-hoc values.
5. **MUI `sx=` props** are acceptable for MUI-only components (admin tables, dialogs). Prefer
   CSS tokens in `sx` values (`color: 'var(--color-primary)'`) over hard-coded hex.

### Tokens available

See `src/index.css` `:root` block. Key tokens:

| Token | Purpose |
|---|---|
| `--color-bg`, `--color-bg-paper` | Surface backgrounds |
| `--color-text-primary`, `--color-text-secondary` | Text |
| `--color-primary`, `--color-primary-hover` | Brand / interactive |
| `--color-danger`, `--color-danger-hover` | Destructive actions |
| `--color-success`, `--color-warning` | Status |
| `--color-border` | Borders and dividers |
| `--radius-md`, `--radius-lg` | Border radii |

### Changes made in this issue

| File | Change |
|---|---|
| `ContributionSuccessModal.tsx/css` | 5 inline blocks → token CSS classes (done in #2201) |
| `BadgeGallery.tsx/css` | `h3` margin/font + error `color` → `.badge-gallery__heading` / `.badge-gallery__error` |
| `JoinGroupButton.tsx` + new `JoinGroupButton.css` | tx-link, confirm-row, error span, dismiss button → CSS classes |

### Dead CSS removed

- `--space-1/2/3/4/6/8` removed in #2028 (never referenced)
- `--radius-sm`, `--radius-xl` removed in #2028 (never referenced)
- `responsive.css` removed in #2028 (never imported)
