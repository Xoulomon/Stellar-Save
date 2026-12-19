/**
 * OfflineIndicator — behavior tests (replaces snapshot assertions)
 *
 * Issue #2281: Remove brittle snapshots and replace with behavior assertions
 * that remain correct across styling or markup changes.
 *
 * Assertions follow the pattern:
 *   - What text / role / state is visible?
 *   - What is NOT rendered in a given state?
 *   - Semantic accessibility properties.
 *
 * The snapshot file (OfflineIndicator.snapshot.test.tsx) is kept alongside
 * this file for now — the policy document (SNAPSHOT_POLICY.md) describes when
 * snapshot tests are acceptable and when they must be replaced with behavior
 * assertions.
 */
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { OfflineIndicator } from '../components/OfflineIndicator';

// ── Mock ──────────────────────────────────────────────────────────────────────

const mockUseSyncStatus = vi.fn();

vi.mock('../hooks/offline', () => ({
  useSyncStatus: () => mockUseSyncStatus(),
}));

// ── Helpers ───────────────────────────────────────────────────────────────────

function renderOffline(overrides: Partial<{
  connectionStatus: string;
  syncStatus: string;
  queueCount: number;
  lastSyncTime: Date | null;
}> = {}) {
  mockUseSyncStatus.mockReturnValue({
    connectionStatus: 'online',
    syncStatus: 'idle',
    queueCount: 0,
    lastSyncTime: null,
    ...overrides,
  });
  return render(<OfflineIndicator />);
}

// ═════════════════════════════════════════════════════════════════════════════
// Renders nothing when online and idle
// ═════════════════════════════════════════════════════════════════════════════

describe('OfflineIndicator — online and idle', () => {
  it('renders nothing when online, idle, and queue is empty', () => {
    const { container } = renderOffline();
    expect(container.firstChild).toBeNull();
  });

  it('does not display any status text when nothing is happening', () => {
    renderOffline();
    expect(screen.queryByText(/offline/i)).toBeNull();
    expect(screen.queryByText(/syncing/i)).toBeNull();
    expect(screen.queryByText(/error/i)).toBeNull();
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Offline state
// ═════════════════════════════════════════════════════════════════════════════

describe('OfflineIndicator — offline', () => {
  it('displays "Offline" label when connection is lost', () => {
    renderOffline({ connectionStatus: 'offline', queueCount: 0 });
    expect(screen.getByText(/offline/i)).toBeInTheDocument();
  });

  it('shows the queued count in the label when there are pending actions', () => {
    renderOffline({ connectionStatus: 'offline', queueCount: 5 });
    expect(screen.getByText(/5 queued/i)).toBeInTheDocument();
  });

  it('does not show a queue count when the queue is empty', () => {
    renderOffline({ connectionStatus: 'offline', queueCount: 0 });
    // The label must NOT include any number.
    const label = screen.getByText(/offline/i).textContent ?? '';
    expect(label).not.toMatch(/\d+ queued/i);
  });

  it('renders a visual indicator (the chip is present)', () => {
    const { container } = renderOffline({ connectionStatus: 'offline', queueCount: 2 });
    // A chip/badge element must be rendered — test by role or text, not class name.
    expect(container.firstChild).not.toBeNull();
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Syncing state
// ═════════════════════════════════════════════════════════════════════════════

describe('OfflineIndicator — syncing', () => {
  it('displays "Syncing" label while sync is in progress', () => {
    renderOffline({ syncStatus: 'syncing', queueCount: 1 });
    expect(screen.getByText(/syncing/i)).toBeInTheDocument();
  });

  it('does not display the offline label when syncing', () => {
    renderOffline({ syncStatus: 'syncing', queueCount: 1 });
    expect(screen.queryByText(/^offline$/i)).toBeNull();
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Error state
// ═════════════════════════════════════════════════════════════════════════════

describe('OfflineIndicator — sync error', () => {
  it('displays a sync error label', () => {
    renderOffline({ syncStatus: 'error' });
    expect(screen.getByText(/sync error/i)).toBeInTheDocument();
  });

  it('does not display "Offline" text in the error state', () => {
    renderOffline({ syncStatus: 'error', connectionStatus: 'online' });
    expect(screen.queryByText(/^offline$/i)).toBeNull();
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Pending queue (online but queue not empty)
// ═════════════════════════════════════════════════════════════════════════════

describe('OfflineIndicator — online with pending items', () => {
  it('shows the pending count when online but queue is non-empty', () => {
    renderOffline({ connectionStatus: 'online', syncStatus: 'idle', queueCount: 2 });
    expect(screen.getByText(/2 pending/i)).toBeInTheDocument();
  });

  it('renders the indicator when there is a pending queue', () => {
    const { container } = renderOffline({
      connectionStatus: 'online',
      syncStatus: 'idle',
      queueCount: 1,
    });
    expect(container.firstChild).not.toBeNull();
  });
});
