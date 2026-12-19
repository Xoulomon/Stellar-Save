/**
 * @deprecated Import from `./fixtures/mock_data` instead.
 *
 * This shim exists only to avoid a large diff across all callers while the
 * migration is in progress (issue #2230). All production paths that
 * dynamically import this file (admin routes, CSV export) must be updated to
 * use the fixtures path; this file will be deleted once migration is complete.
 */
export {
  mockGroups,
  mockMembers,
  mockTransactions,
  mockInteractions,
  mockAuditLogs,
} from './fixtures/mock_data';
