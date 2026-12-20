/**
 * Tests for StateView component — Issue #2204
 *
 * Covers all three states (loading, error, empty) plus the happy-path
 * children render, priority ordering, and prop pass-through.
 */
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import { StateView } from './StateView';

// ── Loading state ─────────────────────────────────────────────────────────────

describe('StateView — loading state', () => {
  it('renders LoadingState when loading=true', () => {
    render(<StateView loading><p>content</p></StateView>);
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.queryByText('content')).not.toBeInTheDocument();
  });

  it('shows custom loading message', () => {
    render(<StateView loading loadingMessage="Fetching groups…" />);
    expect(screen.getByText('Fetching groups…')).toBeInTheDocument();
  });

  it('loading takes priority over error', () => {
    render(<StateView loading error="Something broke" />);
    // Should show loading, not error alert
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('loading takes priority over empty', () => {
    render(<StateView loading empty><p>content</p></StateView>);
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.queryByText('content')).not.toBeInTheDocument();
  });
});

// ── Error state ───────────────────────────────────────────────────────────────

describe('StateView — error state', () => {
  it('renders ErrorState when error is a non-empty string', () => {
    render(<StateView error="Network failed" />);
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText('Network failed')).toBeInTheDocument();
  });

  it('does not render error when error is null', () => {
    render(<StateView error={null}><p>content</p></StateView>);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('content')).toBeInTheDocument();
  });

  it('does not render error when error is false', () => {
    render(<StateView error={false}><p>content</p></StateView>);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('renders retry button when onRetry provided', () => {
    const onRetry = vi.fn();
    render(<StateView error="Failed" onRetry={onRetry} />);
    const retryBtn = screen.getByRole('button', { name: /retry/i });
    expect(retryBtn).toBeInTheDocument();
    fireEvent.click(retryBtn);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('renders custom retryLabel', () => {
    render(<StateView error="Failed" onRetry={vi.fn()} retryLabel="Try again" />);
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument();
  });

  it('error takes priority over empty', () => {
    render(<StateView error="Oops" empty />);
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});

// ── Empty state ───────────────────────────────────────────────────────────────

describe('StateView — empty state', () => {
  it('renders EmptyState when empty=true', () => {
    render(<StateView empty><p>content</p></StateView>);
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.queryByText('content')).not.toBeInTheDocument();
  });

  it('renders custom emptyTitle', () => {
    render(<StateView empty emptyTitle="No groups yet" />);
    expect(screen.getByText('No groups yet')).toBeInTheDocument();
  });

  it('renders emptyDescription', () => {
    render(<StateView empty emptyDescription="Create your first group to get started." />);
    expect(screen.getByText('Create your first group to get started.')).toBeInTheDocument();
  });

  it('renders action button with emptyActionLabel', () => {
    const onEmptyAction = vi.fn();
    render(
      <StateView empty emptyActionLabel="Create Group" onEmptyAction={onEmptyAction} />
    );
    const btn = screen.getByRole('button', { name: 'Create Group' });
    expect(btn).toBeInTheDocument();
    fireEvent.click(btn);
    expect(onEmptyAction).toHaveBeenCalledTimes(1);
  });

  it('renders emptyIllustration', () => {
    render(<StateView empty emptyIllustration={<span data-testid="icon">📭</span>} />);
    expect(screen.getByTestId('icon')).toBeInTheDocument();
  });
});

// ── Happy-path / children ─────────────────────────────────────────────────────

describe('StateView — children (happy path)', () => {
  it('renders children when loading=false, error=null, empty=false', () => {
    render(
      <StateView>
        <p>Actual content</p>
      </StateView>
    );
    expect(screen.getByText('Actual content')).toBeInTheDocument();
  });

  it('renders multiple children', () => {
    render(
      <StateView>
        <p>First</p>
        <p>Second</p>
      </StateView>
    );
    expect(screen.getByText('First')).toBeInTheDocument();
    expect(screen.getByText('Second')).toBeInTheDocument();
  });

  it('renders nothing extra when no children and all flags false', () => {
    const { container } = render(<StateView />);
    // Fragment renders — container should be essentially empty
    expect(container.firstChild).toBeNull();
  });
});

// ── Priority ordering ─────────────────────────────────────────────────────────

describe('StateView — priority: loading > error > empty > children', () => {
  it('shows loading when all flags true', () => {
    render(<StateView loading error="err" empty><p>data</p></StateView>);
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText('data')).not.toBeInTheDocument();
  });

  it('shows error when loading=false, error set, empty=true', () => {
    render(<StateView loading={false} error="Something broke" empty><p>data</p></StateView>);
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText('data')).not.toBeInTheDocument();
  });

  it('shows empty when loading=false, error=null, empty=true', () => {
    render(<StateView loading={false} error={null} empty emptyTitle="Empty"><p>data</p></StateView>);
    expect(screen.getByText('Empty')).toBeInTheDocument();
    expect(screen.queryByText('data')).not.toBeInTheDocument();
  });
});
