import { useContext, useCallback, useMemo } from 'react';

import { WalletConnectionContext } from '../wallet/WalletConnectionProvider';
import { WalletSigningContext } from '../wallet/WalletSigningProvider';
import { freighterAdapter } from '../wallet/freighterAdapter';
import { createFreighterSigner, signTransactionXdr } from '../services/transactionSigningService';

import type { WalletContextValue } from '../wallet/types';

/**
 * Consolidated wallet hook that combines connection and signing context
 * Consolidates duplicate Freighter calls into a single entry point
 * 
 * Features:
 * - Merged context values from WalletConnectionProvider and WalletSigningProvider
 * - Consolidated Freighter API calls via freighterAdapter
 * - Memoized transaction signing with Freighter integration
 * - Error handling for wallet not connected scenario
 * 
 * Usage:
 * ```tsx
 * const { connect, activeAddress, signTransaction } = useWallet();
 * 
 * // Connect wallet
 * await connect();
 * 
 * // Sign and submit transaction
 * const signedXdr = await signTransaction(transactionXdr);
 * ```
 */
export function useWallet(): WalletContextValue {
  const connection = useContext(WalletConnectionContext);
  const signing = useContext(WalletSigningContext);
  
  if (!connection || !signing) {
    throw new Error('useWallet must be used within WalletProvider.');
  }

  // Consolidate Freighter signing through unified adapter
  const consolidatedSign = useCallback(
    async (transactionXdr: string) => {
      if (!connection.activeAddress) {
        throw new Error('Wallet not connected. Please connect your wallet first.');
      }
      
      try {
        // Use Freighter adapter for consolidated calls
        const signer = createFreighterSigner();
        const signedXdr = await signTransactionXdr(transactionXdr, signer, {
          address: connection.activeAddress,
        });
        return signedXdr;
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Failed to sign transaction';
        throw new Error(`Freighter signing failed: ${errorMessage}`);
      }
    },
    [connection.activeAddress]
  );

  // Check if Freighter is available
  const isFreighterAvailable = useCallback(async (): Promise<boolean> => {
    try {
      return await freighterAdapter.isInstalled();
    } catch {
      return false;
    }
  }, []);

  // Get Freighter network
  const getFreighterNetwork = useCallback(async (): Promise<string> => {
    try {
      return await freighterAdapter.getNetwork();
    } catch (error) {
      throw new Error(
        `Failed to get Freighter network: ${error instanceof Error ? error.message : 'Unknown error'}`
      );
    }
  }, []);

  // Get Freighter address
  const getFreighterAddress = useCallback(async (): Promise<string> => {
    try {
      return await freighterAdapter.getAddress();
    } catch (error) {
      throw new Error(
        `Failed to get Freighter address: ${error instanceof Error ? error.message : 'Unknown error'}`
      );
    }
  }, []);

  // Memoize consolidated context
  const consolidatedContext = useMemo(
    () => ({
      ...connection,
      ...signing,
      // Override sign method to use consolidated Freighter calls
      signTransaction: consolidatedSign,
      // Add Freighter utility methods
      freighter: {
        isInstalled: isFreighterAvailable,
        getNetwork: getFreighterNetwork,
        getAddress: getFreighterAddress,
      },
    }),
    [connection, signing, consolidatedSign, isFreighterAvailable, getFreighterNetwork, getFreighterAddress]
  );

  return consolidatedContext as WalletContextValue;
}
