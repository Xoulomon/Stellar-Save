import { describe, expect, it } from 'vitest';

import {
  createInitialSigningState,
  signingReducer,
  type SigningEvent,
  type SigningState,
} from './signingMachine';

function transition(state: SigningState, ...events: SigningEvent[]) {
  return events.reduce(signingReducer, state);
}

describe('signingReducer', () => {
  it('initializes in the idle status', () => {
    expect(createInitialSigningState()).toEqual({
      status: 'idle',
      signedTxXdr: null,
      txHash: null,
      error: null,
    });
  });

  it('allows the full happy path idle → signing → pending → confirmed', () => {
    const confirmed = transition(
      createInitialSigningState(),
      { type: 'beginSigning' },
      { type: 'signed', signedTxXdr: 'signed-xdr' },
      { type: 'confirmed', txHash: 'tx-1' }
    );
    expect(confirmed).toEqual({
      status: 'confirmed',
      signedTxXdr: 'signed-xdr',
      txHash: 'tx-1',
      error: null,
    });
  });

  it('allows failure from the signing status and reset back to idle', () => {
    const signing = transition(createInitialSigningState(), { type: 'beginSigning' });
    const error = new Error('User rejected the transaction in wallet.');
    const failed = signingReducer(signing, { type: 'failed', error });
    expect(failed.status).toBe('failed');
    expect(failed.error).toBe(error.message);

    expect(signingReducer(failed, { type: 'reset' })).toEqual(createInitialSigningState());
  });

  it('normalises non-Error payloads into a readable error message', () => {
    const signing = transition(createInitialSigningState(), { type: 'beginSigning' });
    const failed = signingReducer(signing, {
      type: 'failed',
      error: 'Wallet produced an opaque failure',
    });
    expect(failed.status).toBe('failed');
    expect(failed.error).toBe('Wallet produced an opaque failure');
  });

  it('allows failure from the pending status', () => {
    const pending = transition(
      createInitialSigningState(),
      { type: 'beginSigning' },
      { type: 'signed', signedTxXdr: 'signed-xdr' }
    );
    const failed = signingReducer(pending, {
      type: 'failed',
      error: new Error('Network error: transaction timed out.'),
    });
    expect(failed.status).toBe('failed');
    expect(failed.signedTxXdr).toBe('signed-xdr');
    expect(failed.error).toBe('Network error: transaction timed out.');
  });

  it('records the signed XDR when entering the pending status', () => {
    const pending = transition(
      createInitialSigningState(),
      { type: 'beginSigning' },
      { type: 'signed', signedTxXdr: 'signed-xdr' }
    );
    expect(pending).toEqual({
      status: 'pending',
      signedTxXdr: 'signed-xdr',
      txHash: null,
      error: null,
    });
  });

  it('resets from confirmed to idle and clears all payloads', () => {
    const confirmed = transition(
      createInitialSigningState(),
      { type: 'beginSigning' },
      { type: 'signed', signedTxXdr: 'signed-xdr' },
      { type: 'confirmed', txHash: 'tx-1' }
    );
    expect(signingReducer(confirmed, { type: 'reset' })).toEqual(createInitialSigningState());
  });

  it('ignores every event that is invalid for the current status', () => {
    const idle = createInitialSigningState();
    const signing = signingReducer(idle, { type: 'beginSigning' });
    const pending = signingReducer(signing, { type: 'signed', signedTxXdr: 'signed-xdr' });
    const confirmed = signingReducer(pending, { type: 'confirmed', txHash: 'tx-1' });
    const failed = signingReducer(pending, { type: 'failed', error: new Error('failed') });
    const states = [idle, signing, pending, confirmed, failed];
    const allEvents: SigningEvent[] = [
      { type: 'beginSigning' },
      { type: 'signed', signedTxXdr: 'unexpected' },
      { type: 'confirmed', txHash: 'unexpected' },
      { type: 'failed', error: new Error('unexpected') },
      { type: 'reset' },
    ];
    const allowedByStatus: Record<SigningState['status'], string[]> = {
      idle: ['beginSigning', 'reset'],
      signing: ['signed', 'failed', 'reset'],
      pending: ['confirmed', 'failed', 'reset'],
      confirmed: ['reset'],
      failed: ['reset'],
    };

    for (const state of states) {
      for (const event of allEvents) {
        if (!allowedByStatus[state.status].includes(event.type)) {
          expect(signingReducer(state, event)).toBe(state);
        }
      }
    }
  });
});
