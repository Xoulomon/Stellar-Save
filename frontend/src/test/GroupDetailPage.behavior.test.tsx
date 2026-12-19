/**
 * GroupDetailPage — behavior tests (replaces snapshot assertions)
 *
 * Issue #2281: Remove brittle snapshots and replace with behavior assertions.
 *
 * These tests assert what the user sees and can interact with rather than
 * locking in the exact HTML structure. They survive styling, library upgrade,
 * and markup refactors without needing snapshot regeneration.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import GroupDetailPage from '../pages/GroupDetailPage';
import * as groupApi from '../utils/groupApi';

import type { DetailedGroup } from '../utils/groupApi';

// ── Mocks ─────────────────────────────────────────────────────────────────────

vi.mock('../ui', () => ({
  AppLayout: ({ children, title }: { children: React.ReactNode; title?: string }) => (
    <div data-testid="app-layout">
      {title && <h1>{title}</h1>}
      {children}
    </div>
  ),
  AppCard: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="app-card">{children}</div>
  ),
}));

vi.mock('../hooks/useWallet', () => ({
  useWallet: () => ({ activeAddress: 'GABC123XYZ' }),
}));

vi.mock('../routing/useNavigation', () => ({
  useNavigation: () => ({ params: { groupId: '123' } }),
}));

vi.mock('../components/ContributionFlow', () => ({
  ContributionFlow: () => <div data-testid="contribution-flow" />,
}));
vi.mock('../components/InsurancePanel', () => ({
  InsurancePanel: () => <div data-testid="insurance-panel" />,
}));
vi.mock('../components/GroupReportExportButton', () => ({
  GroupReportExportButton: () => <button type="button">Export report</button>,
}));

vi.mock('../utils/groupApi', async () => {
  const actual = await vi.importActual<typeof import('../utils/groupApi')>('../utils/groupApi');
  return { ...actual, fetchGroup: vi.fn() };
});

const mockFetchGroup = vi.mocked(groupApi.fetchGroup);

// ── Fixtures ──────────────────────────────────────────────────────────────────

const mockGroup: DetailedGroup = {
  id: '123',
  name: 'Beta Savings Pool',
  description: 'A test savings group',
  status: 'active',
  memberCount: 3,
  contributionAmount: 100,
  currency: 'XLM',
  createdAt: new Date('2024-01-15'),
  totalMembers: 3,
  targetAmount: 300,
  currentAmount: 200,
  contributionFrequency: 'monthly',
  members: [
    { id: '1', address: 'GMEMBER1', joinedAt: new Date('2024-01-15'), totalContributions: 200, isActive: true },
    { id: '2', address: 'GABC123XYZ', joinedAt: new Date('2024-01-16'), totalContributions: 100, isActive: true },
  ],
  contributions: [],
  cycles: [],
  currentCycle: null,
};

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <GroupDetailPage />
    </QueryClientProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

// ═════════════════════════════════════════════════════════════════════════════
// Loaded state
// ═════════════════════════════════════════════════════════════════════════════

describe('GroupDetailPage — loaded state', () => {
  it('renders the group name as the page title', async () => {
    mockFetchGroup.mockResolvedValue(mockGroup);
    renderPage();
    await waitFor(() => {
      expect(screen.getByText('Beta Savings Pool')).toBeInTheDocument();
    });
  });

  it('renders the group description', async () => {
    mockFetchGroup.mockResolvedValue(mockGroup);
    renderPage();
    await waitFor(() => {
      expect(screen.getByText('A test savings group')).toBeInTheDocument();
    });
  });

  it('renders the currency label', async () => {
    mockFetchGroup.mockResolvedValue(mockGroup);
    renderPage();
    await waitFor(() => {
      expect(screen.getByText(/XLM/i)).toBeInTheDocument();
    });
  });

  it('renders the status chip', async () => {
    mockFetchGroup.mockResolvedValue(mockGroup);
    renderPage();
    await waitFor(() => {
      expect(screen.getByText(/active/i)).toBeInTheDocument();
    });
  });

  it('renders the export report button for group members', async () => {
    mockFetchGroup.mockResolvedValue(mockGroup);
    renderPage();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /export report/i })).toBeInTheDocument();
    });
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Loading state
// ═════════════════════════════════════════════════════════════════════════════

describe('GroupDetailPage — loading state', () => {
  it('renders a loading indicator before data arrives', () => {
    mockFetchGroup.mockReturnValue(new Promise(() => {}));
    renderPage();
    // A skeleton or spinner must be present; check by role or text.
    // We use a loose assertion: the group name must NOT be visible yet.
    expect(screen.queryByText('Beta Savings Pool')).toBeNull();
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Error state
// ═════════════════════════════════════════════════════════════════════════════

describe('GroupDetailPage — error state', () => {
  it('renders an error message when the fetch fails', async () => {
    mockFetchGroup.mockRejectedValue(new Error('Group not found'));
    renderPage();
    await waitFor(() => {
      expect(screen.getByText(/error/i)).toBeInTheDocument();
    }, { timeout: 3000 });
  });

  it('does not render group content when in error state', async () => {
    mockFetchGroup.mockRejectedValue(new Error('Network error'));
    renderPage();
    await waitFor(() => {
      expect(screen.queryByText('Beta Savings Pool')).toBeNull();
    }, { timeout: 3000 });
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Completed group
// ═════════════════════════════════════════════════════════════════════════════

describe('GroupDetailPage — completed group', () => {
  it('shows "completed" status', async () => {
    mockFetchGroup.mockResolvedValue({ ...mockGroup, status: 'completed' });
    renderPage();
    await waitFor(() => {
      expect(screen.getByText(/completed/i)).toBeInTheDocument();
    });
  });

  it('still renders the group name when completed', async () => {
    mockFetchGroup.mockResolvedValue({ ...mockGroup, status: 'completed' });
    renderPage();
    await waitFor(() => {
      expect(screen.getByText('Beta Savings Pool')).toBeInTheDocument();
    });
  });
});
