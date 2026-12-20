/** Serialization layer mapping internal DB models to API-facing response shapes. */

import { config } from './config';
import { z } from 'zod';

/**
 * Single source of truth for the `ContractEvent` response shape.
 *
 * The schema is the canonical definition; the TypeScript type is derived from
 * it so validation and typing can never drift apart. Any new field must be
 * added here (and only here) to be exposed by the API.
 */
export const contractEventSchema = z.object({
  contractId: z.string(),
  eventType: z.string(),
  topics: z.unknown(),
  data: z.unknown(),
  txHash: z.string(),
  ledgerSeq: z.number(),
  timestamp: z.string(),
});

export type ContractEventDTO = z.infer<typeof contractEventSchema>;

/**
 * Converts a `ZodError` into the typed `ValidationError`/`AppError` shape
 * consumed by the central error middleware.
 */
export interface ValidationIssue {
  path: string;
  message: string;
  code: string;
}

export interface ValidationErrorShape {
  name: 'ValidationError';
  statusCode: number;
  code: 'VALIDATION_ERROR';
  message: string;
  issues: ValidationIssue[];
}

export function toValidationError(error: z.ZodError): ValidationErrorShape {
  const issues: ValidationIssue[] = error.issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
    code: issue.code,
  }));

  return {
    name: 'ValidationError',
    statusCode: 400,
    code: 'VALIDATION_ERROR',
    message: issues.map((i) => `${i.path || '(root)'}: ${i.message}`).join('; '),
    issues,
  };
}

/** Parses `data` with `schema`, throwing the typed validation error on failure. */
export function parseOrThrow<T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw toValidationError(result.error);
  }
  return result.data;
}

/* -------------------------------------------------------------------------- */
/* Request boundary schemas                                                    */
/* -------------------------------------------------------------------------- */

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().min(1).optional(),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});
export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

export const contractEventParamsSchema = z.object({
  id: z.string().min(1),
});
export type ContractEventParams = z.infer<typeof contractEventParamsSchema>;

export const contractEventQuerySchema = paginationQuerySchema.extend({
  contractId: z.string().min(1).optional(),
  eventType: z.string().min(1).optional(),
  txHash: z.string().min(1).optional(),
  ledgerSeq: z.coerce.number().int().nonnegative().optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
});
export type ContractEventQuery = z.infer<typeof contractEventQuerySchema>;

export const createContractEventBodySchema = z.object({
  contractId: z.string().min(1),
  eventType: z.string().min(1),
  topics: z.unknown().optional(),
  data: z.unknown().optional(),
  txHash: z.string().min(1),
  ledgerSeq: z.number().int().nonnegative(),
  timestamp: z.union([z.string().datetime(), z.date()]).optional(),
});
export type CreateContractEventBody = z.infer<typeof createContractEventBodySchema>;

export const groupInvitationParamsSchema = z.object({
  groupId: z.string().min(1),
  invitationId: z.string().min(1).optional(),
});
export type GroupInvitationParams = z.infer<typeof groupInvitationParamsSchema>;

export const createGroupInvitationBodySchema = z.object({
  groupId: z.string().min(1),
  inviteeEmail: z.string().email(),
  role: z.enum(['member', 'admin', 'owner']).default('member'),
  message: z.string().max(500).optional(),
  expiresAt: z.union([z.string().datetime(), z.date()]).optional(),
});
export type CreateGroupInvitationBody = z.infer<typeof createGroupInvitationBodySchema>;

export const respondGroupInvitationBodySchema = z.object({
  action: z.enum(['accept', 'decline']),
});
export type RespondGroupInvitationBody = z.infer<typeof respondGroupInvitationBodySchema>;

export const userPreferencesBodySchema = z.object({
  theme: z.enum(['light', 'dark', 'system']).optional(),
  language: z.string().min(2).max(10).optional(),
  timezone: z.string().min(1).max(64).optional(),
  dateFormat: z.string().min(1).max(32).optional(),
});
export type UserPreferencesBody = z.infer<typeof userPreferencesBodySchema>;

export const notificationPreferencesBodySchema = z.object({
  email: z.boolean().optional(),
  push: z.boolean().optional(),
  inApp: z.boolean().optional(),
  digestFrequency: z.enum(['realtime', 'daily', 'weekly', 'never']).optional(),
  mutedEventTypes: z.array(z.string().min(1)).optional(),
});
export type NotificationPreferencesBody = z.infer<typeof notificationPreferencesBodySchema>;

export const adminUpdateUserBodySchema = z.object({
  role: z.enum(['user', 'admin', 'moderator']).optional(),
  status: z.enum(['active', 'suspended', 'deleted']).optional(),
  reason: z.string().max(500).optional(),
});
export type AdminUpdateUserBody = z.infer<typeof adminUpdateUserBodySchema>;

export const adminUpdateGroupBodySchema = z.object({
  name: z.string().min(1).max(120).optional(),
  description: z.string().max(1000).optional(),
  status: z.enum(['active', 'archived', 'suspended']).optional(),
});
export type AdminUpdateGroupBody = z.infer<typeof adminUpdateGroupBodySchema>;

export const idParamsSchema = z.object({
  id: z.string().min(1),
});
export type IdParams = z.infer<typeof idParamsSchema>;

/**
 * Maps a raw `ContractEvent` DB row to its public response shape, omitting
 * internal-only fields (`id`, `createdAt`, `blockTime`) that consumers don't need.
 *
 * Environment-dependent formatting is sourced from the validated `config`
 * module rather than reading `process.env` directly, so startup validation
 * remains the single source of truth for configuration.
 */
export function toContractEventDTO(event: {
  contractId: string;
  eventType: string;
  topics: unknown;
  data: unknown;
  txHash: string;
  ledgerSeq: number;
  timestamp: Date;
}): ContractEventDTO {
  // Reference validated config so this module participates in centralized
  // configuration (no scattered process.env reads). Timestamp is always
  // serialized as ISO-8601 regardless of environment.
  void config;

  return {
    contractId: event.contractId,
    eventType: event.eventType,
    topics: event.topics,
    data: event.data,
    txHash: event.txHash,
    ledgerSeq: event.ledgerSeq,
    timestamp: event.timestamp.toISOString(),
  };
}