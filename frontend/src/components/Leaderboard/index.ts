/**
 * Leaderboard component module
 *
 * This module provides a composable leaderboard interface with:
 * - LeaderboardHead: Renders sortable column headers
 * - LeaderboardRow: Renders individual leaderboard entries
 *
 * Example usage:
 * ```tsx
 * <LeaderboardHead columns={columns} />
 * {members.map(member => (
 *   <LeaderboardRow key={member.id} data={member} onClick={() => navigate(`/member/${member.id}`)} />
 * ))}
 * ```
 */

export { LeaderboardHead, type LeaderboardHeadProps } from './LeaderboardHead';
export { LeaderboardRow, type LeaderboardRowData, type LeaderboardRowProps } from './LeaderboardRow';
