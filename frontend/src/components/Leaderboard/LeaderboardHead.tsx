import { Box, Skeleton, Stack, Tooltip, Typography } from '@mui/material';
import type { ReactNode } from 'react';

export interface LeaderboardHeadProps {
  columns: Array<{
    key: string;
    label: ReactNode;
    width?: string;
    align?: 'left' | 'center' | 'right';
    sortable?: boolean;
  }>;
  isLoading?: boolean;
}

/**
 * Reusable leaderboard header component.
 * Displays column headers with optional sorting indicators.
 */
export function LeaderboardHead({ columns, isLoading }: LeaderboardHeadProps) {
  if (isLoading) {
    return (
      <Box sx={{ display: 'flex', gap: 2, padding: 2, bgcolor: 'action.hover' }}>
        {columns.map((col) => (
          <Skeleton key={col.key} variant="text" width={col.width || '100px'} />
        ))}
      </Box>
    );
  }

  return (
    <Box sx={{ display: 'flex', gap: 2, padding: 2, bgcolor: 'action.hover', fontWeight: 700 }}>
      {columns.map((col) => (
        <Tooltip key={col.key} title={col.sortable ? 'Click to sort' : ''}>
          <Typography
            component="span"
            sx={{
              flex: 1,
              textAlign: col.align || 'left',
              cursor: col.sortable ? 'pointer' : 'default',
              opacity: col.sortable ? 1 : 0.7,
            }}
          >
            {col.label}
          </Typography>
        </Tooltip>
      ))}
    </Box>
  );
}
