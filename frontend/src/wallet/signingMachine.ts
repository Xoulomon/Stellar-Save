/**
 * SigningMachine — Issue #2210
 *
 * Reducer-based state machine for the wallet transaction signing flow.
 *
 * Statuses:
 *   idle      — no signing in progress
 *   signing   — wallet extension prompt is open / signature request in flight
 *   pending   — signed XDR returned, awaiting network submission/confirmation
 *   confirmed — transaction confirmed on-chain
 *   failed    — signing or submission failed
 *
 * Transitions (an event is only applied when it is valid for the current
 * status; stale events are ignored):
 *   idle      --beginSigning--> signing
 *   signing   --signed---------> pending
 *   signing   --failed---------> failed
 *   pending   --confirmed------> confirmed
 *   pending   --failed---------> failed
 *   any       --reset----------> idle
 */

export type SigningStatus = 'idle' | 'signing' | 'pending' | 'confirmed' | 'failed';

export interface SigningState {
  status: SigningStatus;
  signedTxXdr: string | null;
  txHash: string | null;
  error: string | null;
}

export type SigningEvent =
  | { type: 'beginSigning' }
  | { type: 'signed'; signedTxXdr: string }
  | { type: 'confirmed'; txHash: string }
  | { type: 'failed'; error: unknown }
  | { type: 'reset' };

export function createInitialSigningState(): SigningState {
  return { status: 'idle', signedTxXdr: null, txHash: null, error: null };
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Transition only on events valid for the current status; stale events are ignored. */
export function signingReducer(state: SigningState, event: SigningEvent): SigningState {
  switch (event.type) {
    case 'beginSigning':
      return state.status === 'idle'
        ? { ...createInitialSigningState(), status: 'signing' }
        : state;
    case 'signed':
      return state.status === 'signing'
        ? { ...state, status: 'pending', signedTxXdr: event.signedTxXdr, error: null }
        : state;
    case 'confirmed':
      return state.status === 'pending'
        ? { ...state, status: 'confirmed', txHash: event.txHash, error: null }
        : state;
    case 'failed':
      return state.status === 'signing' || state.status === 'pending'
        ? { ...state, status: 'failed', error: toErrorMessage(event.error) }
        : state;
    case 'reset':
      return createInitialSigningState();
  }
}
