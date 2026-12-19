import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { LeaderboardRow, type LeaderboardRowData } from './LeaderboardRow';

describe('LeaderboardRow', () => {
  const mockData: LeaderboardRowData = {
    rank: 1,
    name: 'John Doe',
    address: 'GAAAAA...',
    amount: '1000 XLM',
    trend: 'up',
  };

  it('renders member information', () => {
    render(<LeaderboardRow data={mockData} />);

    expect(screen.getByText('John Doe')).toBeInTheDocument();
    expect(screen.getByText('1000 XLM')).toBeInTheDocument();
  });

  it('displays gold medal for rank 1', () => {
    render(<LeaderboardRow data={mockData} />);

    expect(screen.getByText('🥇')).toBeInTheDocument();
  });

  it('displays numeric rank for rank > 3', () => {
    const data = { ...mockData, rank: 5 };
    render(<LeaderboardRow data={data} />);

    expect(screen.getByText('5')).toBeInTheDocument();
  });

  it('displays trend indicator', () => {
    render(<LeaderboardRow data={mockData} />);

    expect(screen.getByText('▲')).toHaveStyle('color: rgb(76, 175, 80)'); // success.main color
  });

  it('calls onClick handler when clicked', async () => {
    const handleClick = vi.fn();
    const user = userEvent.setup();

    const { container } = render(<LeaderboardRow data={mockData} onClick={handleClick} />);

    await user.click(container.firstChild as HTMLElement);

    expect(handleClick).toHaveBeenCalled();
  });

  it('renders badge when provided', () => {
    const data = { ...mockData, badge: 'Top Contributor' };
    render(<LeaderboardRow data={data} />);

    expect(screen.getByText('Top Contributor')).toBeInTheDocument();
  });

  it('shows downward trend indicator', () => {
    const data = { ...mockData, trend: 'down' };
    render(<LeaderboardRow data={data} />);

    expect(screen.getByText('▼')).toHaveStyle('color: rgb(211, 47, 47)'); // error.main color
  });
});
