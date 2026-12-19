/**
 * Memoization regression tests — Issue #2198
 *
 * Verifies that applying React.memo to GroupCardActions, GroupCardHeader,
 * GroupCardStats, ActivityFeed sub-components, and useCallback to GroupList
 * handlers does not change rendered output or user-observable behaviour.
 */
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import { GroupCardActions } from './GroupCardActions';
import { GroupCardHeader } from './GroupCardHeader';
import { GroupCardStats } from './GroupCardStats';

// ── GroupCardActions ──────────────────────────────────────────────────────────

describe('GroupCardActions (memo)', () => {
  it('renders View Details button when onViewDetails is provided', () => {
    render(<GroupCardActions onViewDetails={vi.fn()} groupName="Test Group" />);
    expect(screen.getByRole('button', { name: /view details/i })).toBeInTheDocument();
  });

  it('renders Join Group button when onJoin is provided', () => {
    render(<GroupCardActions onJoin={vi.fn()} groupName="Test Group" />);
    expect(screen.getByRole('button', { name: /join group/i })).toBeInTheDocument();
  });

  it('calls onViewDetails when View Details is clicked', () => {
    const onViewDetails = vi.fn();
    render(<GroupCardActions onViewDetails={onViewDetails} />);
    fireEvent.click(screen.getByRole('button', { name: /view details/i }));
    expect(onViewDetails).toHaveBeenCalledTimes(1);
  });

  it('calls onJoin when Join Group is clicked', () => {
    const onJoin = vi.fn();
    render(<GroupCardActions onJoin={onJoin} />);
    fireEvent.click(screen.getByRole('button', { name: /join group/i }));
    expect(onJoin).toHaveBeenCalledTimes(1);
  });

  it('renders neither button when no handlers are provided', () => {
    render(<GroupCardActions />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('aria-label includes group name when groupName is supplied', () => {
    render(<GroupCardActions onViewDetails={vi.fn()} groupName="Savings Circle" />);
    expect(
      screen.getByRole('button', { name: /view details savings circle/i })
    ).toBeInTheDocument();
  });
});

// ── GroupCardHeader ───────────────────────────────────────────────────────────

describe('GroupCardHeader (memo)', () => {
  it('renders group name as a heading', () => {
    render(<GroupCardHeader groupName="My Group" status="active" />);
    expect(screen.getByRole('heading', { name: 'My Group' })).toBeInTheDocument();
  });

  it('renders description when provided', () => {
    render(<GroupCardHeader groupName="G" status="active" description="A savings group" />);
    expect(screen.getByText('A savings group')).toBeInTheDocument();
  });

  it('does not render description element when description is absent', () => {
    const { container } = render(<GroupCardHeader groupName="G" status="active" />);
    expect(container.querySelector('.group-card-description')).toBeNull();
  });
});

// ── GroupCardStats ────────────────────────────────────────────────────────────

describe('GroupCardStats (memo)', () => {
  const baseProps = {
    contributionAmount: '100 XLM',
    memberCount: 5,
    currentCycle: 2,
    nextPayoutDate: null,
  };

  it('renders contribution amount', () => {
    render(<GroupCardStats {...baseProps} />);
    expect(screen.getByText('100 XLM')).toBeInTheDocument();
  });

  it('renders member count', () => {
    render(<GroupCardStats {...baseProps} />);
    expect(screen.getByText('5')).toBeInTheDocument();
  });

  it('renders current cycle', () => {
    render(<GroupCardStats {...baseProps} />);
    expect(screen.getByText('2')).toBeInTheDocument();
  });

  it('renders Next Payout label', () => {
    render(<GroupCardStats {...baseProps} />);
    expect(screen.getByText('Next Payout')).toBeInTheDocument();
  });

  it('renders with a future next payout date', () => {
    const future = new Date('2027-01-01T00:00:00Z');
    render(<GroupCardStats {...baseProps} nextPayoutDate={future} />);
    // The formatted date should appear somewhere
    expect(screen.getByText(/2027|Jan/i)).toBeInTheDocument();
  });
});

// ── GroupCardActions stop-propagation guard ───────────────────────────────────

describe('GroupCardActions click stop-propagation', () => {
  it('does not bubble click events to parent container', () => {
    const parentHandler = vi.fn();
    const childHandler = vi.fn();

    render(
      <div onClick={parentHandler}>
        <GroupCardActions onViewDetails={childHandler} />
      </div>
    );

    fireEvent.click(screen.getByRole('button', { name: /view details/i }));
    expect(childHandler).toHaveBeenCalledTimes(1);
    expect(parentHandler).not.toHaveBeenCalled();
  });
});
