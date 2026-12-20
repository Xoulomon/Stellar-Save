/**
 * StateView — Issue #2204
 *
 * Single component that unifies the three async-data feedback states:
 * loading, empty, and error.  Replaces ad-hoc patterns like:
 *
 *   if (loading) return <LinearProgress />;
 *   if (error)   return <p>{error}</p>;
 *   if (!data)   return <EmptyState />;
 *
 * Usage:
 *   <StateView loading={isLoading} error={error} empty={data.length === 0}>
 *     <ActualContent />
 *   </StateView>
 *
 * When all three flags are false the children are rendered normally, so
 * callers never need an extra boolean gate.
 */
import type { ReactNode } from 'react';

import { EmptyState } from '../EmptyState/EmptyState';
import { ErrorState } from '../ErrorState/ErrorState';
import { LoadingState } from '../LoadingState/LoadingState';

export interface StateViewProps {
  /** Show the loading indicator. Takes priority over `empty` and `error`. */
  loading?: boolean;
  /** Show the error state. Takes priority over `empty`. */
  error?: string | null | false;
  /** Show the empty state. Only shown when `loading` and `error` are falsy. */
  empty?: boolean;

  // ── Loading customisation ─────────────────────────────────────────────────
  /** Message displayed inside the loading indicator. Defaults to "Loading…". */
  loadingMessage?: string;
  /** Fill the full viewport when loading. */
  loadingFullPage?: boolean;

  // ── Error customisation ───────────────────────────────────────────────────
  /** Called when the user clicks the retry button on the error state. */
  onRetry?: () => void;
  /** Label for the retry button. Defaults to "Retry". */
  retryLabel?: string;
  /** Fill the full viewport on error. */
  errorFullPage?: boolean;

  // ── Empty customisation ───────────────────────────────────────────────────
  /** Heading shown in the empty state. Defaults to "Nothing here". */
  emptyTitle?: string;
  /** Supporting text under the empty-state heading. */
  emptyDescription?: string;
  /** CTA label for the empty-state action button. */
  emptyActionLabel?: string;
  /** Called when the user clicks the empty-state action button. */
  onEmptyAction?: () => void;
  /** Optional illustration / icon for the empty state. */
  emptyIllustration?: ReactNode;

  /** Additional CSS class applied to the root wrapper. */
  className?: string;

  /** Content rendered when none of the three states are active. */
  children?: ReactNode;
}

/**
 * StateView
 *
 * Priority: loading > error > empty > children.
 */
export function StateView({
  loading = false,
  error,
  empty = false,
  loadingMessage,
  loadingFullPage,
  onRetry,
  retryLabel,
  errorFullPage,
  emptyTitle,
  emptyDescription,
  emptyActionLabel,
  onEmptyAction,
  emptyIllustration,
  className,
  children,
}: StateViewProps) {
  if (loading) {
    return (
      <LoadingState
        message={loadingMessage}
        fullPage={loadingFullPage}
        className={className}
      />
    );
  }

  if (error) {
    return (
      <ErrorState
        message={typeof error === 'string' ? error : 'Something went wrong.'}
        onRetry={onRetry}
        retryLabel={retryLabel}
        fullPage={errorFullPage}
        className={className}
      />
    );
  }

  if (empty) {
    return (
      <EmptyState
        title={emptyTitle}
        description={emptyDescription}
        actionLabel={emptyActionLabel}
        onAction={onEmptyAction}
        illustration={emptyIllustration}
        className={className}
      />
    );
  }

  return <>{children}</>;
}

export default StateView;
