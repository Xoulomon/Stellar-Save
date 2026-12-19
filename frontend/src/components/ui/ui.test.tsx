/**
 * Tests for the standardized UI state barrel (issue #2032).
 *
 * Verifies that LoadingState, EmptyState, and ErrorState are correctly
 * re-exported from the ui/ barrel and behave as expected including
 * the ARIA enhancements added in this issue.
 */
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import { LoadingState, EmptyState, ErrorState } from './index';

// ── LoadingState ──────────────────────────────────────────────────────────────

describe('LoadingState (via ui barrel)', () => {
  it('renders with role="status"', () => {
    render(<LoadingState />);
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('renders default message', () => {
    render(<LoadingState />);
    expect(screen.getByText('Loading…')).toBeInTheDocument();
  });

  it('renders custom message', () => {
    render(<LoadingState message="Fetching groups…" />);
    expect(screen.getByText('Fetching groups…')).toBeInTheDocument();
  });

  it('applies full-page class when fullPage=true', () => {
    const { container } = render(<LoadingState fullPage />);
    expect(container.firstChild).toHaveClass('loading-state--full-page');
  });

  it('spinner is aria-hidden', () => {
    const { container } = render(<LoadingState />);
    const spinner = container.querySelector('.loading-state__spinner');
    expect(spinner).toHaveAttribute('aria-hidden', 'true');
  });
});

// ── EmptyState ────────────────────────────────────────────────────────────────

describe('EmptyState (via ui barrel)', () => {
  it('renders with role="status" (issue #2032 addition)', () => {
    render(<EmptyState />);
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('aria-label defaults to the visible title', () => {
    render(<EmptyState title="No groups found" />);
    const el = screen.getByRole('status');
    expect(el).toHaveAttribute('aria-label', 'No groups found');
  });

  it('aria-label is overridable', () => {
    render(<EmptyState title="No groups found" aria-label="Custom accessible name" />);
    expect(screen.getByRole('status')).toHaveAttribute('aria-label', 'Custom accessible name');
  });

  it('renders action button with correct text', () => {
    render(<EmptyState actionLabel="Create Group" onAction={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Create Group' })).toBeInTheDocument();
  });

  it('calls onAction when action button is clicked', () => {
    const onAction = vi.fn();
    render(<EmptyState actionLabel="Go" onAction={onAction} />);
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('renders illustration when provided', () => {
    render(<EmptyState illustration={<span data-testid="icon">🌟</span>} />);
    expect(screen.getByTestId('icon')).toBeInTheDocument();
  });

  it('applies custom className', () => {
    const { container } = render(<EmptyState className="my-class" />);
    expect(container.firstChild).toHaveClass('my-class');
  });

  it('renders description when provided', () => {
    render(<EmptyState description="Start by creating your first group." />);
    expect(screen.getByText('Start by creating your first group.')).toBeInTheDocument();
  });

  it('does not render action button when actionLabel is absent', () => {
    render(<EmptyState />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('does not render description element when description is absent', () => {
    const { container } = render(<EmptyState />);
    expect(container.querySelector('.empty-state__description')).toBeNull();
  });
});

// ── ErrorState ────────────────────────────────────────────────────────────────

describe('ErrorState (via ui barrel)', () => {
  it('renders with role="alert"', () => {
    render(<ErrorState message="Something went wrong" />);
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('renders the error message', () => {
    render(<ErrorState message="Network timeout" />);
    expect(screen.getByText('Network timeout')).toBeInTheDocument();
  });

  it('renders retry button with aria-label when onRetry is provided', () => {
    const onRetry = vi.fn();
    render(<ErrorState message="Fetch failed" onRetry={onRetry} />);
    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();
  });

  it('calls onRetry when retry button is clicked', () => {
    const onRetry = vi.fn();
    render(<ErrorState message="Fetch failed" onRetry={onRetry} />);
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('does not render retry button when onRetry is absent', () => {
    render(<ErrorState message="Something failed" />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('applies custom retryLabel', () => {
    render(<ErrorState message="Failed" onRetry={vi.fn()} retryLabel="Try again" />);
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument();
  });

  it('applies full-page class when fullPage=true', () => {
    const { container } = render(<ErrorState message="Error" fullPage />);
    expect(container.firstChild).toHaveClass('error-state--full-page');
  });
});

// ── UI Primitives (#2201) ─────────────────────────────────────────────────────

import { Button } from './Button';
import { Input } from './Input';
import { Modal } from './Modal';

describe('Button primitive (ui barrel)', () => {
  it('renders with primary variant by default', () => {
    render(<Button>Save</Button>);
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
  });

  it('renders all variants without crashing', () => {
    const { unmount } = render(
      <>
        <Button variant="primary">P</Button>
        <Button variant="secondary">S</Button>
        <Button variant="danger">D</Button>
        <Button variant="ghost">G</Button>
      </>
    );
    expect(screen.getAllByRole('button')).toHaveLength(4);
    unmount();
  });

  it('shows spinner when loading', () => {
    const { container } = render(<Button loading>Loading</Button>);
    expect(container.querySelector('.btn-spinner')).toBeInTheDocument();
  });

  it('is disabled when loading', () => {
    render(<Button loading>Saving</Button>);
    expect(screen.getByRole('button')).toBeDisabled();
  });

  it('applies correct size class', () => {
    const { container } = render(<Button size="lg">Big</Button>);
    expect(container.querySelector('.btn-lg')).toBeInTheDocument();
  });
});

describe('Input primitive (ui barrel)', () => {
  it('renders a text input by default', () => {
    render(<Input label="Name" />);
    expect(screen.getByRole('textbox')).toBeInTheDocument();
  });

  it('renders with error state', () => {
    render(<Input label="Email" error="Invalid email" />);
    expect(screen.getByText('Invalid email')).toBeInTheDocument();
    expect(screen.getByRole('textbox')).toHaveAttribute('aria-invalid', 'true');
  });

  it('renders helper text', () => {
    render(<Input label="Amount" helperText="In XLM" />);
    expect(screen.getByText('In XLM')).toBeInTheDocument();
  });

  it('shows required indicator', () => {
    const { container } = render(<Input label="Address" required />);
    expect(container.querySelector('.input-label-required')).toBeInTheDocument();
  });
});

describe('Modal primitive (ui barrel)', () => {
  it('renders dialog when open', () => {
    render(
      <Modal open onClose={vi.fn()} title="Test Modal">
        <p>Content</p>
      </Modal>
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Test Modal')).toBeInTheDocument();
  });

  it('does not render when closed', () => {
    render(
      <Modal open={false} onClose={vi.fn()} title="Hidden">
        <p>Content</p>
      </Modal>
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('calls onClose when close button is clicked', () => {
    const onClose = vi.fn();
    render(
      <Modal open onClose={onClose} title="Closeable">
        <p>body</p>
      </Modal>
    );
    fireEvent.click(screen.getByRole('button', { name: /close dialog/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('renders footer content', () => {
    render(
      <Modal open onClose={vi.fn()} title="With footer" footer={<button>Confirm</button>}>
        <p>body</p>
      </Modal>
    );
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeInTheDocument();
  });
});
