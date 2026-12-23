import { useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { CreateGroupForm } from '../components/CreateGroupForm';
import { ErrorState } from '../components/ErrorState';
import { LoadingState } from '../components/LoadingState';
import { useWallet } from '../hooks/useWallet';
import { logger } from '../lib/logger';
import { queryKeys } from '../lib/queryKeys';
import { createGroup } from '../utils/groupApi';
import { updateInsuranceSettings } from '../utils/insuranceApi';

import type { GroupData } from '../utils/groupApi';

const CreateGroupPage: React.FC = () => {
  const { activeAddress } = useWallet();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [txError, setTxError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const handleSubmit = async (data: GroupData) => {
    if (!activeAddress) {
      setTxError('Please connect your Freighter wallet first!');
      return;
    }

    setIsSubmitting(true);
    setTxError(null);
    setSuccessMessage(null);

    try {
      const groupId = await createGroup(data);

      // Persist insurance settings if enabled
      if (data.insuranceEnabled) {
        await updateInsuranceSettings(groupId, {
          enabled: true,
          premiumRate: data.insurancePremiumRate / 100,
        });
      }

      // A brand-new group should show up in the shared groups list the
      // next time GroupsPage/BrowseGroupsPage read from the cache.
      void queryClient.invalidateQueries({ queryKey: queryKeys.groups.all() });
      setSuccessMessage('Group created successfully');
      setTimeout(() => navigate(`/groups/${groupId}`), 2000);
    } catch (error) {
      logger.error('Failed to create group:', error);
      setTxError(
        error instanceof Error ? error.message : 'Failed to create group. Please try again.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCancel = () => navigate('/dashboard');

  return (
    <div className="create-group-page" data-testid="create-group-page">
      <div className="page-header">
        <h1>Create New ROSCA Group</h1>
        <p className="page-subtitle">Set up a new Rotating Savings and Credit Association group</p>
      </div>

      <CreateGroupForm
        onSubmit={handleSubmit}
        onCancel={handleCancel}
        isSubmitting={isSubmitting}
      />

      {isSubmitting && <LoadingState message="Submitting transaction to Stellar…" />}

      {successMessage && (
        <div role="status" aria-live="polite" data-testid="group-created-success">
          {successMessage}
        </div>
      )}

      {txError && !isSubmitting && (
        <div data-testid="group-create-error">
          <ErrorState message={txError} onRetry={() => setTxError(null)} retryLabel="Dismiss" />
        </div>
      )}
    </div>
  );
};

export default CreateGroupPage;
