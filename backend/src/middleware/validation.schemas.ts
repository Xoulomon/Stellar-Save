/**
 * Request validation schemas.
 *
 * All request schemas are defined once in the canonical DTO/validation module
 * (`../dto`) and re-exported here so existing middleware imports keep working
 * without duplicating schema definitions.
 */
export {
  groupInvitationSchema,
  kycSubmitSchema,
  notificationPreferencesSchema,
  deviceTokenSchema,
  rampDepositSchema,
  rampWithdrawSchema,
  proposalSchema,
  voteSchema,
  insuranceClaimSchema,
  userPreferencesSchema,
  apiKeySchema,
  webhookSchema,
  complianceScreenSchema,
  sepTransferSchema,
  passwordChangeSchema,
  dataExportSchema,
} from '../dto';
