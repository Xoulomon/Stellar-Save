/**
 * Frontend utilities index - re-exports for easy imports.
 *
 * Usage: import { calculateCycleProgress, errorHandler } from '@/utils';
 */

export {
  calculateCycleProgress,
  type CycleProgressResult,
  calculateCycleProgressFromDeadline,
} from './cycleProgress';
export { errorHandler, formatErrorMessage, type ParsedError } from './errorHandler';
export type { GroupData, PublicGroup } from './groupApi';
export { createGroup, fetchGroups } from './groupApi';
export { isValidStellarAddress, validateAddress } from './validateAddress';
export {
  formatAmount,
  type FormatAmountOptions,
  formatDate,
  formatDateRelative,
  formatDateAbsolute,
  type FormatDateOptions,
  formatAddress,
  type FormatAddressOptions,
} from '@shared-utils/formatting';
export { CacheService, cache } from './cache';
export {
  STROOPS_PER_XLM,
  formatXlm,
  formatXlmAmount,
  formatUsd,
  formatPercentage,
  formatProgress,
  formatBytes,
  formatDurationHours,
  formatShortDate,
  formatRelativeTime,
  formatDateRange,
  formatShortAddress,
} from './formatters';
