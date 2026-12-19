import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';

import { LeaderboardHead } from './LeaderboardHead';

describe('LeaderboardHead', () => {
  it('renders column headers', () => {
    const columns = [
      { key: 'rank', label: 'Rank' },
      { key: 'name', label: 'Member' },
      { key: 'amount', label: 'Total Contributed' },
    ];

    render(<LeaderboardHead columns={columns} isLoading={false} />);

    expect(screen.getByText('Rank')).toBeInTheDocument();
    expect(screen.getByText('Member')).toBeInTheDocument();
    expect(screen.getByText('Total Contributed')).toBeInTheDocument();
  });

  it('renders skeletons when loading', () => {
    const columns = [
      { key: 'rank', label: 'Rank' },
      { key: 'name', label: 'Member' },
    ];

    const { container } = render(<LeaderboardHead columns={columns} isLoading={true} />);

    expect(container.querySelectorAll('.MuiSkeleton-root')).toHaveLength(2);
  });

  it('applies correct styles for sortable columns', () => {
    const columns = [{ key: 'amount', label: 'Amount', sortable: true }];

    render(<LeaderboardHead columns={columns} isLoading={false} />);

    const header = screen.getByText('Amount');
    expect(header).toHaveStyle('cursor: pointer');
  });
});
