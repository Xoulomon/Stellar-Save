/**
 * Contribution factories — re-exported from the central factory index.
 *
 * Consumers should import from `tests/factories` (the index) rather than
 * this file directly. This module exists as a named entry-point so IDE
 * tooling and import maps can resolve contributions separately when needed.
 */

export {
  createContribution,
  createContributionsForCycle,
  createMissedContribution,
  resetFactorySequences,
} from './index';

export type { TestContribution, ContributionStatus } from './index';
