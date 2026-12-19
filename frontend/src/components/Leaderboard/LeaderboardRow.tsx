import { Box, Chip, Stack, Tooltip, Typography } from '@mui/material';
import { formatAddress } from '@shared-utils/formatting';

export interface LeaderboardRowData {
  rank: number;
  name: string;
  address: string;
  amount: string;
  trend: 'up' | 'down' | 'stable';
  badge?: string;
}

interface LeaderboardRowProps {
  data: LeaderboardRowData;
  onClick?: () => void;
}

const MEDAL: Record<number, string> = { 1: '🥇', 2: '🥈', 3: '🥉' };

/**
 * Renders a single leaderboard row with rank, member info, and trend indicator.
 */
export function LeaderboardRow({ data, onClick }: LeaderboardRowProps) {
  const getTrendIcon = (trend: string) => {
    if (trend === 'up') return <Typography color="success.main">▲</Typography>;
    if (trend === 'down') return <Typography color="error.main">▼</Typography>;
    return <Typography color="text.disabled">—</Typography>;
  };

  const getRankBadge = (rank: number) => {
    if (rank <= 3) {
      return (
        <Typography fontSize={22} lineHeight={1}>
          {MEDAL[rank]}
        </Typography>
      );
    }
    return (
      <Box
        sx={{
          width: 32,
          height: 32,
          borderRadius: '50%',
          bgcolor: 'action.selected',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Typography variant="caption" fontWeight={700} color="text.secondary">
          {rank}
        </Typography>
      </Box>
    );
  };

  return (
    <Box
      onClick={onClick}
      sx={{
        display: 'flex',
        gap: 2,
        padding: 2,
        alignItems: 'center',
        '&:hover': {
          bgcolor: 'action.hover',
          cursor: onClick ? 'pointer' : 'default',
        },
      }}
    >
      <Box sx={{ flex: 0.5 }}>{getRankBadge(data.rank)}</Box>
      <Box sx={{ flex: 1 }}>
        <Tooltip title={data.address}>
          <Typography variant="subtitle2">{data.name}</Typography>
        </Tooltip>
        <Typography variant="caption" color="text.secondary">
          {formatAddress(data.address)}
        </Typography>
      </Box>
      <Box sx={{ flex: 0.5, textAlign: 'right' }}>
        <Typography variant="subtitle1" fontWeight={700}>
          {data.amount}
        </Typography>
      </Box>
      <Box sx={{ flex: 0.3, textAlign: 'center' }}>{getTrendIcon(data.trend)}</Box>
      {data.badge && <Chip label={data.badge} size="small" />}
    </Box>
  );
}
