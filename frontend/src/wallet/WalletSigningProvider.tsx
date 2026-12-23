/**
 * WalletSigningProvider — Issue #1462, #2210
 *
 * Responsible for transaction/message signing only:
 * - signTransaction(xdr, opts)
 * - signMessage(message, opts)
 *
 * The transaction signing flow is modelled as a reducer-based state machine
 * (see signingMachine.ts) with statuses idle / signing / pending / confirmed /
 * failed. signTransaction drives idle → signing → pending (or → failed);
 * consumers report on-chain confirmation via confirmTransaction(txHash)
 * (pending → confirmed) and reset the flow with resetSigningStatus().
 *
 * Depends on WalletConnectionProvider being present in the tree.
 */
import React, { createContext, useCallback, useReducer, ReactNode, useContext } from 'react';
import { StellarWalletsKit } from '@creit.tech/stellar-wallets-kit';

import { createInitialSigningState, signingReducer } from './signingMachine';

import type { SigningStatus } from './signingMachine';

// ── Context shape ─────────────────────────────────────────────────────────────

export interface WalletSigningContextValue {
  /**
   * Sign a Stellar transaction XDR string.
   * Returns the signed XDR.
   */
  signTransaction: (
    xdr: string,
    opts?: { networkPassphrase?: string; address?: string }
  ) => Promise<string>;

  /**
   * Sign an arbitrary UTF-8 message.
   * Returns the base64-encoded signature or the signed message string,
   * depending on wallet support.
   *
   * @throws Error if the current wallet does not support message signing.
   */
  signMessage: (message: string, opts?: { address?: string }) => Promise<string>;

  /** Current state of the transaction signing flow. */
  signingStatus: SigningStatus;

  /** Human-readable error message when signingStatus === 'failed'. */
  signingError: string | null;

  /** Report that the signed transaction was confirmed on-chain (pending → confirmed). */
  confirmTransaction: (txHash: string) => void;

  /** Reset the signing flow back to idle (used after success or failure). */
  resetSigningStatus: () => void;
}

export const WalletSigningContext = createContext<WalletSigningContextValue | undefined>(
  undefined
);

// ── Provider ──────────────────────────────────────────────────────────────────

export const WalletSigningProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [signingState, dispatchSigning] = useReducer(
    signingReducer,
    undefined,
    createInitialSigningState
  );

  const signTransaction = useCallback(
    async (
      xdr: string,
      opts?: { networkPassphrase?: string; address?: string }
    ): Promise<string> => {
      dispatchSigning({ type: 'beginSigning' });
      try {
        const { signedTxXdr } = await StellarWalletsKit.signTransaction(xdr, opts);
        dispatchSigning({ type: 'signed', signedTxXdr });
        return signedTxXdr;
      } catch (err) {
        dispatchSigning({
          type: 'failed',
          error: err instanceof Error ? err : new Error(String(err)),
        });
        throw err;
      }
    },
    []
  );

  const signMessage = useCallback(
    async (message: string, opts?: { address?: string }): Promise<string> => {
      const kit = StellarWalletsKit as unknown as Record<string, unknown>;
      if (typeof kit.signMessage === 'function') {
        const result = await (
          kit.signMessage as (
            msg: string,
            o?: { address?: string }
          ) => Promise<{ signedMessage?: string; signature?: string }>
        )(message, opts);
        return result.signedMessage ?? result.signature ?? '';
      }
      throw new Error('Message signing is not supported by the current wallet.');
    },
    []
  );

  const confirmTransaction = useCallback((txHash: string) => {
    dispatchSigning({ type: 'confirmed', txHash });
  }, []);

  const resetSigningStatus = useCallback(() => {
    dispatchSigning({ type: 'reset' });
  }, []);

  const value: WalletSigningContextValue = {
    signTransaction,
    signMessage,
    signingStatus: signingState.status,
    signingError: signingState.error,
    confirmTransaction,
    resetSigningStatus,
  };

  return <WalletSigningContext.Provider value={value}>{children}</WalletSigningContext.Provider>;
};

// ── Narrow hook ───────────────────────────────────────────────────────────────

export function useWalletSigning(): WalletSigningContextValue {
  const ctx = useContext(WalletSigningContext);
  if (!ctx) {
    throw new Error('useWalletSigning must be used within WalletSigningProvider.');
  }
  return ctx;
}
