import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { Button } from './Button';
import { useContract } from '../hooks/useContract';
import { useTransaction, explorerUrl } from '../hooks/useTransaction';
import { useWallet } from '../hooks/useWallet';
import { queryKeys } from '../lib/queryKeys';
import './JoinGroupButton.css';

interface JoinGroupButtonProps {
  groupId: number;
  maxMembers: number;
  currentMembers: number;
  isActive: boolean;
  isMember?: boolean;
  onSuccess?: () => void;
}

export function JoinGroupButton({
  groupId,
  maxMembers,
  currentMembers,
  isActive,
  isMember = false,
  onSuccess,
}: JoinGroupButtonProps) {
  const { activeAddress, status: walletStatus } = useWallet();
  const { joinGroup } = useContract();
  const { state, txHash, error, execute, reset } = useTransaction();
  const [showConfirm, setShowConfirm] = useState(false);
  const queryClient = useQueryClient();

  const isFull = currentMembers >= maxMembers;
  const isPending = state === 'pending';

  if (isMember)
    return (
      <Button disabled size="sm">
        Already Joined
      </Button>
    );
  if (isFull)
    return (
      <Button disabled size="sm">
        Group Full
      </Button>
    );
  if (isActive)
    return (
      <Button disabled size="sm">
        Group Active
      </Button>
    );
  if (walletStatus !== 'connected')
    return (
      <Button disabled size="sm">
        Connect Wallet
      </Button>
    );

  const handleJoin = async () => {
    setShowConfirm(false);
    await execute(async () => {
      const result = await joinGroup({ groupId: BigInt(groupId) });
      if (result.error) throw new Error(result.error.message);
      return result.txHash!;
    });
    if (state !== 'failed') {
      // Joining changes this group's member count/detail and its standing
      // in any group list. queryKeys.groups.all() is ['groups'], and React
      // Query invalidates by key-prefix match, so this also invalidates
      // every groups.list(...)/groups.detail(id) entry -- the shared cache
      // catches up immediately instead of waiting out each query's
      // staleTime.
      void queryClient.invalidateQueries({ queryKey: queryKeys.groups.all() });
      onSuccess?.();
    }
  };

  if (state === 'confirmed') {
    return (
      <div>
        <Button disabled size="sm" variant="ghost">
          Joined ✓
        </Button>
        {txHash && (
          <a
            href={explorerUrl(txHash)}
            target="_blank"
            rel="noopener noreferrer"
            className="join-group-btn__tx-link"
          >
            View TX →
          </a>
        )}
      </div>
    );
  }

  if (showConfirm) {
    return (
      <div className="join-group-btn__confirm-row">
        <Button
          size="sm"
          onClick={handleJoin}
          loading={isPending}
          disabled={isPending || !activeAddress}
        >
          Confirm
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => setShowConfirm(false)}
          disabled={isPending}
        >
          Cancel
        </Button>
        {state === 'failed' && error && (
          <span className="join-group-btn__error">
            {error}{' '}
            <button onClick={reset} className="join-group-btn__dismiss" aria-label="Dismiss error">
              Dismiss
            </button>
          </span>
        )}
      </div>
    );
  }

  return (
    <Button size="sm" onClick={() => setShowConfirm(true)} disabled={isPending}>
      Join Group
    </Button>
  );
}
