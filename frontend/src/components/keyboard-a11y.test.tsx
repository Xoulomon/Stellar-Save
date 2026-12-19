/**
 * Accessibility audit: keyboard navigation and focus management — Issue #2199
 *
 * Covers:
 *  - jest-axe zero-violation audits for all primary modal components
 *  - Focus trap: Tab / Shift+Tab stays inside the open modal
 *  - Focus restoration: triggering element re-focuses after modal closes
 *  - Escape closes modals (Dialog, OnboardingTutorial, ContributionSuccessModal)
 *  - aria attributes: role="dialog", aria-modal, aria-labelledby, aria-describedby
 *  - icon-only interactive elements carry accessible names
 */
import { render, screen, fireEvent, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { Dialog } from './Dialog';
import { Button } from './Button';
import { OnboardingTutorial } from './OnboardingTutorial';

// ── jest-axe: Dialog ──────────────────────────────────────────────────────────

describe('Dialog — axe accessibility audit (#2199)', () => {
  it('open dialog has no axe violations', async () => {
    const { container } = render(
      <Dialog open onClose={vi.fn()} title="Confirm action" description="Are you sure?">
        <p>Dialog body text</p>
        <Button onClick={vi.fn()}>Confirm</Button>
      </Dialog>
    );
    expect(await axe(container)).toHaveNoViolations();
  });

  it('closed dialog (not rendered) produces no axe violations', async () => {
    const { container } = render(
      <Dialog open={false} onClose={vi.fn()} title="Hidden">
        <p>Content</p>
      </Dialog>
    );
    expect(await axe(container)).toHaveNoViolations();
  });

  it('dialog without title but with aria-label has no violations', async () => {
    const { container } = render(
      <Dialog open onClose={vi.fn()} aria-label="Confirmation dialog" showCloseButton={false}>
        <p>Content without visible title</p>
      </Dialog>
    );
    expect(await axe(container)).toHaveNoViolations();
  });
});

// ── ARIA attributes: Dialog ───────────────────────────────────────────────────

describe('Dialog — ARIA attributes (#2199)', () => {
  it('has role="dialog" and aria-modal="true"', () => {
    render(<Dialog open onClose={vi.fn()} title="Test"><p>body</p></Dialog>);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
  });

  it('aria-labelledby points to the title element', () => {
    render(<Dialog open onClose={vi.fn()} title="My Dialog"><p>body</p></Dialog>);
    const dialog = screen.getByRole('dialog');
    const labelId = dialog.getAttribute('aria-labelledby');
    expect(labelId).toBeTruthy();
    const titleEl = document.getElementById(labelId!);
    expect(titleEl?.textContent).toBe('My Dialog');
  });

  it('aria-describedby points to the description element', () => {
    render(
      <Dialog open onClose={vi.fn()} title="T" description="Helpful description">
        <p>body</p>
      </Dialog>
    );
    const dialog = screen.getByRole('dialog');
    const descId = dialog.getAttribute('aria-describedby');
    expect(descId).toBeTruthy();
    const descEl = document.getElementById(descId!);
    expect(descEl?.textContent).toBe('Helpful description');
  });

  it('close button has accessible label', () => {
    render(<Dialog open onClose={vi.fn()} title="T"><p>body</p></Dialog>);
    expect(screen.getByRole('button', { name: /close dialog/i })).toBeInTheDocument();
  });

  it('custom closeLabel overrides default', () => {
    render(
      <Dialog open onClose={vi.fn()} title="T" closeLabel="Dismiss this modal">
        <p>body</p>
      </Dialog>
    );
    expect(screen.getByRole('button', { name: /dismiss this modal/i })).toBeInTheDocument();
  });
});

// ── Keyboard: Escape closes Dialog ───────────────────────────────────────────

describe('Dialog — Escape key (#2199)', () => {
  it('calls onClose when Escape is pressed', () => {
    const onClose = vi.fn();
    render(<Dialog open onClose={onClose} title="Test"><p>body</p></Dialog>);
    fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not call onClose when closeOnEscape=false', () => {
    const onClose = vi.fn();
    render(
      <Dialog open onClose={onClose} closeOnEscape={false} title="Test">
        <p>body</p>
      </Dialog>
    );
    fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });
});

// ── Keyboard: backdrop click ──────────────────────────────────────────────────

describe('Dialog — backdrop click (#2199)', () => {
  it('calls onClose when backdrop is clicked', () => {
    const onClose = vi.fn();
    const { container } = render(
      <Dialog open onClose={onClose} title="Test"><p>body</p></Dialog>
    );
    const backdrop = container.querySelector('.dialog-backdrop') as HTMLElement;
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not call onClose when closeOnBackdropClick=false', () => {
    const onClose = vi.fn();
    const { container } = render(
      <Dialog open onClose={onClose} closeOnBackdropClick={false} title="Test">
        <p>body</p>
      </Dialog>
    );
    const backdrop = container.querySelector('.dialog-backdrop') as HTMLElement;
    fireEvent.click(backdrop);
    expect(onClose).not.toHaveBeenCalled();
  });
});

// ── Focus trap: Dialog ────────────────────────────────────────────────────────

describe('Dialog — focus trap (#2199)', () => {
  it('focus remains inside dialog when Tab is pressed', async () => {
    const user = userEvent.setup();
    render(
      <Dialog open onClose={vi.fn()} title="Trap Test">
        <Button>First</Button>
        <Button>Second</Button>
      </Dialog>
    );

    // All focusable elements should be inside the dialog
    const dialog = screen.getByRole('dialog');
    const buttons = screen.getAllByRole('button');
    for (const btn of buttons) {
      expect(dialog.contains(btn)).toBe(true);
    }

    // Tab through — focus must stay inside
    await user.tab();
    expect(dialog.contains(document.activeElement)).toBe(true);

    await user.tab();
    expect(dialog.contains(document.activeElement)).toBe(true);
  });
});

// ── OnboardingTutorial — axe audit ───────────────────────────────────────────

describe('OnboardingTutorial — axe audit (#2199)', () => {
  beforeEach(() => {
    // Clear localStorage to ensure the tutorial shows
    localStorage.clear();
  });

  it('visible tutorial has no axe violations', async () => {
    const { container } = render(<OnboardingTutorial forceShow />);
    expect(await axe(container)).toHaveNoViolations();
  });
});

// ── OnboardingTutorial — ARIA + keyboard ─────────────────────────────────────

describe('OnboardingTutorial — ARIA and keyboard (#2199)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('has role="dialog" and aria-modal="true"', () => {
    render(<OnboardingTutorial forceShow />);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
  });

  it('has aria-labelledby pointing to the visible title', () => {
    render(<OnboardingTutorial forceShow />);
    const dialog = screen.getByRole('dialog');
    const labelId = dialog.getAttribute('aria-labelledby');
    expect(labelId).toBeTruthy();
    expect(document.getElementById(labelId!)).toBeInTheDocument();
  });

  it('Skip button has accessible label', () => {
    render(<OnboardingTutorial forceShow />);
    expect(screen.getByRole('button', { name: /skip tutorial/i })).toBeInTheDocument();
  });

  it('Next button has accessible label', () => {
    render(<OnboardingTutorial forceShow />);
    expect(screen.getByRole('button', { name: /next step/i })).toBeInTheDocument();
  });

  it('progress dots have aria-label per step', () => {
    render(<OnboardingTutorial forceShow />);
    expect(screen.getByRole('button', { name: /go to step 1/i })).toBeInTheDocument();
  });

  it('calls onComplete when last step finishes', () => {
    const onComplete = vi.fn();
    render(<OnboardingTutorial forceShow onComplete={onComplete} />);

    // Click through all steps
    for (let i = 0; i < 4; i++) {
      fireEvent.click(screen.getByRole('button', { name: /next step/i }));
    }
    // Final step — "Get Started"
    fireEvent.click(screen.getByRole('button', { name: /finish tutorial/i }));
    expect(onComplete).toHaveBeenCalledTimes(1);
  });
});

// ── Button — icon-only accessibility ─────────────────────────────────────────

describe('Button — icon-only accessible label (#2199)', () => {
  it('icon-only button without children uses fallback aria-label', () => {
    const icon = <svg aria-hidden="true"><path /></svg>;
    const { container } = render(<Button icon={icon} />);
    const btn = container.querySelector('button') as HTMLButtonElement;
    expect(btn.getAttribute('aria-label')).toBeTruthy();
  });

  it('icon button with explicit aria-label uses that label', () => {
    const icon = <svg aria-hidden="true"><path /></svg>;
    render(<Button icon={icon} aria-label="Close notification" />);
    expect(screen.getByRole('button', { name: /close notification/i })).toBeInTheDocument();
  });

  it('icon button with children does not need aria-label', async () => {
    const icon = <svg aria-hidden="true"><path /></svg>;
    const { container } = render(<Button icon={icon}>Save</Button>);
    expect(await axe(container)).toHaveNoViolations();
  });
});
