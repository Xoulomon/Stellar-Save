# Snapshot Test Policy

**Issue #2281** — Remove brittle snapshots; replace with behavior assertions.

This document is the canonical policy for snapshot tests in the frontend
test suite. All contributors must follow it. Code review must enforce it.

---

## The core rule

**Snapshot tests are banned as the primary assertion for component behavior.**

A snapshot locks in the current HTML structure — including CSS class names,
attribute ordering, and whitespace — and breaks on any markup change, even one
that is entirely cosmetic and correct. The cost of maintaining that signal is
higher than its value.

**Behavior assertions** (what text is visible, which buttons are enabled, what
ARIA roles are present) remain correct across styling, library upgrades, and
markup refactors. Write those instead.

---

## When a snapshot is acceptable

A snapshot is acceptable only in the following narrow cases:

| Case | Reason |
|---|---|
| A financial display (amounts, totals, percentages) | Numbers that change must be reviewed by a human before the snapshot is updated. |
| A document with a known, stable structure (e.g. a generated PDF or CSV export) | The file format is itself the contract. |
| A debug-only test that is explicitly marked `@skip` and never runs in CI | Not a live regression check. |

In all other cases, replace the snapshot with behavior assertions.

---

## Replacing a snapshot

1. Delete the `expect(container).toMatchSnapshot()` call.
2. Replace it with one or more of:
   - `screen.getByText(...)` — text visible to the user
   - `screen.getByRole(...)` — semantic role (button, heading, link, …)
   - `screen.getByTestId(...)` — `data-testid` attributes on key elements
   - `expect(element).toBeInTheDocument()` / `not.toBeInTheDocument()`
   - `expect(element).toHaveAttribute(...)` / `toBeDisabled()` / etc.
3. Remove the entry from the `.snap` file (or delete the file if it is now empty).
4. Do **not** run `vitest -u` to bulk-regenerate snapshots. Each snap entry must
   be intentional.

---

## Reviewing a snapshot diff

When a snapshot diff appears in a pull request, the reviewer must:

1. Read the changed lines (not just accept them).
2. For financial displays: verify every number, sign, and unit against the
   component that produced them.
3. Ask: "Is this change what the PR claims to do?"
4. If the diff includes `NaN`, `undefined`, `Infinity`, or missing rows, block
   the PR — these indicate a real bug. Fix the component, not the snapshot.

---

## The existing snapshot files

The three `.snap` files in this directory were present before issue #2281:

| File | Status |
|---|---|
| `financialDisplay.snapshot.test.tsx.snap` | **Retained.** Financial numbers require human review on diff. See `SNAPSHOT_REVIEW.md` for the full review contract. |
| `OfflineIndicator.snapshot.test.tsx.snap` | **Superseded.** Use `OfflineIndicator.behavior.test.tsx` for new coverage. The snapshot file is kept for reference until it is confirmed that behavior coverage is complete. |
| `GroupDetailPage.snapshot.test.tsx.snap` | **Superseded.** Use `GroupDetailPage.behavior.test.tsx` for new coverage. Same retention policy as above. |

A future cleanup task will delete the superseded snap files once the behavior
tests have been running in CI for one full sprint without regressions.

---

## Checklist for new tests

Before merging a test file that uses `toMatchSnapshot()`:

- [ ] The test covers financial data (amounts, totals, rates).
- [ ] A comment explains *what* the snapshot is checking and *why* a snapshot
      is the right tool.
- [ ] `SNAPSHOT_REVIEW.md` (or an equivalent doc) is updated to include the
      new snapshot under its review contract.
- [ ] The snap file is committed to the PR, not auto-generated in CI.

If you cannot check all four boxes, replace the snapshot with behavior assertions.

---

## References

- `SNAPSHOT_REVIEW.md` — review contract for financial-display snapshots.
- `OfflineIndicator.behavior.test.tsx` — example behavior test replacing a snapshot.
- `GroupDetailPage.behavior.test.tsx` — example behavior test replacing a snapshot.
- Vitest snapshot docs: https://vitest.dev/guide/snapshot.html
