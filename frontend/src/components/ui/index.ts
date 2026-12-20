
/**
 * Standardized UI state components (issue #2032).
 *
 * This barrel provides the single import point for the three canonical
 * "async data" feedback components used throughout the application.
 *
 * Usage:
 *   import { LoadingState, EmptyState, ErrorState } from '@/components/ui';
 *
 * UI primitives (issue #2201) — Button, Input, Modal:
 *   import { Button, Input, Modal } from '@/components/ui';
 */

// Async data state components
export { LoadingState } from '../LoadingState/LoadingState';
export type { LoadingStateProps } from '../LoadingState/LoadingState';

export { EmptyState } from '../EmptyState/EmptyState';
export type { EmptyStateProps } from '../EmptyState/EmptyState';

export { ErrorState } from '../ErrorState/ErrorState';
export type { ErrorStateProps } from '../ErrorState/ErrorState';

// StateView (#2204)
export { StateView } from '../StateView/StateView';
export type { StateViewProps } from '../StateView/StateView';

// UI Primitives (#2201)
export { Button } from './Button';
export { Input } from './Input';
export { Modal } from './Modal';
export type { ModalProps } from './Modal';
