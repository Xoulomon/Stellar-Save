/**
 * Shared Zod schema edge-case tests — Issue #2203
 *
 * Covers group creation, contribution, scheduled contribution, and recovery
 * validation schemas with boundary values and cross-field rules.
 */
import { describe, it, expect } from 'vitest';

import {
  createGroupFormSchema,
  groupDataSchema,
  fieldValidators,
  validateFormStep,
  validateAndTransformFormData,
  VALIDATION_CONSTANTS,
} from './groupSchema';

import {
  validateContributionAmount,
  validateScheduledContribution,
  DEFAULT_CONTRIBUTION_LIMITS,
  translateValidationMessage,
} from './contributionSchema';

import {
  validateGuardianAddress,
  validateThreshold,
  RECOVERY_MESSAGES,
  guardianAddressSchema,
} from './recoverySchema';

const {
  GROUP_NAME_MIN,
  GROUP_NAME_MAX,
  MIN_CONTRIBUTION_XLM,
  MAX_CONTRIBUTION_XLM,
  MIN_MEMBERS,
  MAX_MEMBERS_LIMIT,
  VALID_CYCLE_DURATIONS,
  STROOPS_PER_XLM,
} = VALIDATION_CONSTANTS;

// Valid base form data for reuse
const VALID_FORM: Record<string, string> = {
  name: 'Stellar Savers',
  description: 'A test savings group',
  contributionAmount: '10',
  cycleDuration: String(VALID_CYCLE_DURATIONS[0]),
  maxMembers: '5',
  minMembers: '2',
};

// ── createGroupFormSchema ─────────────────────────────────────────────────────

describe('createGroupFormSchema — name field', () => {
  it('accepts name at minimum length', () => {
    expect(() =>
      createGroupFormSchema.parse({ ...VALID_FORM, name: 'A'.repeat(GROUP_NAME_MIN) })
    ).not.toThrow();
  });

  it('accepts name at maximum length', () => {
    expect(() =>
      createGroupFormSchema.parse({ ...VALID_FORM, name: 'A'.repeat(GROUP_NAME_MAX) })
    ).not.toThrow();
  });

  it('rejects name below minimum length', () => {
    const result = createGroupFormSchema.safeParse({
      ...VALID_FORM,
      name: 'AB',
    });
    expect(result.success).toBe(false);
  });

  it('rejects name exceeding maximum length', () => {
    const result = createGroupFormSchema.safeParse({
      ...VALID_FORM,
      name: 'A'.repeat(GROUP_NAME_MAX + 1),
    });
    expect(result.success).toBe(false);
  });

  it('trims whitespace from name before validation', () => {
    expect(() =>
      createGroupFormSchema.parse({ ...VALID_FORM, name: '  Stellar Savers  ' })
    ).not.toThrow();
  });
});

describe('createGroupFormSchema — contributionAmount field', () => {
  it('accepts minimum contribution amount', () => {
    expect(() =>
      createGroupFormSchema.parse({ ...VALID_FORM, contributionAmount: String(MIN_CONTRIBUTION_XLM) })
    ).not.toThrow();
  });

  it('accepts maximum contribution amount', () => {
    expect(() =>
      createGroupFormSchema.parse({ ...VALID_FORM, contributionAmount: String(MAX_CONTRIBUTION_XLM) })
    ).not.toThrow();
  });

  it('rejects zero contribution amount', () => {
    const result = createGroupFormSchema.safeParse({ ...VALID_FORM, contributionAmount: '0' });
    expect(result.success).toBe(false);
  });

  it('rejects negative contribution amount', () => {
    const result = createGroupFormSchema.safeParse({ ...VALID_FORM, contributionAmount: '-1' });
    expect(result.success).toBe(false);
  });

  it('rejects non-numeric contribution amount', () => {
    const result = createGroupFormSchema.safeParse({ ...VALID_FORM, contributionAmount: 'abc' });
    expect(result.success).toBe(false);
  });

  it('rejects amount exceeding maximum', () => {
    const result = createGroupFormSchema.safeParse({
      ...VALID_FORM,
      contributionAmount: String(MAX_CONTRIBUTION_XLM + 1),
    });
    expect(result.success).toBe(false);
  });
});

describe('createGroupFormSchema — member count fields', () => {
  it('accepts minimum maxMembers', () => {
    expect(() =>
      createGroupFormSchema.parse({ ...VALID_FORM, maxMembers: String(MIN_MEMBERS) })
    ).not.toThrow();
  });

  it('accepts maximum maxMembers', () => {
    expect(() =>
      createGroupFormSchema.parse({ ...VALID_FORM, maxMembers: String(MAX_MEMBERS_LIMIT) })
    ).not.toThrow();
  });

  it('rejects maxMembers exceeding limit', () => {
    const result = createGroupFormSchema.safeParse({
      ...VALID_FORM,
      maxMembers: String(MAX_MEMBERS_LIMIT + 1),
    });
    expect(result.success).toBe(false);
  });

  it('rejects maxMembers below minimum', () => {
    const result = createGroupFormSchema.safeParse({ ...VALID_FORM, maxMembers: '1' });
    expect(result.success).toBe(false);
  });

  it('rejects minMembers below minimum', () => {
    const result = createGroupFormSchema.safeParse({ ...VALID_FORM, minMembers: '1' });
    expect(result.success).toBe(false);
  });
});

describe('createGroupFormSchema — cycleDuration field', () => {
  it.each(VALID_CYCLE_DURATIONS)('accepts valid duration %s', (dur) => {
    expect(() =>
      createGroupFormSchema.parse({ ...VALID_FORM, cycleDuration: String(dur) })
    ).not.toThrow();
  });

  it('rejects invalid cycle duration', () => {
    const result = createGroupFormSchema.safeParse({ ...VALID_FORM, cycleDuration: '999' });
    expect(result.success).toBe(false);
  });
});

// ── fieldValidators ───────────────────────────────────────────────────────────

describe('fieldValidators', () => {
  it('name validator returns null for valid input', () => {
    expect(fieldValidators.name('Stellar Savers')).toBeNull();
  });

  it('name validator returns error string for too-short input', () => {
    expect(fieldValidators.name('AB')).not.toBeNull();
  });

  it('contributionAmount validator returns null for valid input', () => {
    expect(fieldValidators.contributionAmount('100')).toBeNull();
  });

  it('contributionAmount validator returns error for zero', () => {
    expect(fieldValidators.contributionAmount('0')).not.toBeNull();
  });

  it('maxMembers validator returns null for valid input', () => {
    expect(fieldValidators.maxMembers('5')).toBeNull();
  });

  it('maxMembers validator returns error for over-limit', () => {
    expect(fieldValidators.maxMembers(String(MAX_MEMBERS_LIMIT + 1))).not.toBeNull();
  });
});

// ── validateFormStep ──────────────────────────────────────────────────────────

describe('validateFormStep', () => {
  it('step 1 passes with valid name and description', () => {
    const errors = validateFormStep(1, { name: 'Savers', description: 'A group' });
    expect(Object.keys(errors)).toHaveLength(0);
  });

  it('step 1 fails with short name', () => {
    const errors = validateFormStep(1, { name: 'AB', description: 'A group' });
    expect(errors).toHaveProperty('name');
  });

  it('step 2 passes with valid amount and duration', () => {
    const errors = validateFormStep(2, {
      contributionAmount: '10',
      cycleDuration: String(VALID_CYCLE_DURATIONS[0]),
    });
    expect(Object.keys(errors)).toHaveLength(0);
  });

  it('step 2 fails with invalid amount', () => {
    const errors = validateFormStep(2, {
      contributionAmount: '0',
      cycleDuration: String(VALID_CYCLE_DURATIONS[0]),
    });
    expect(errors).toHaveProperty('contributionAmount');
  });

  it('step 3 adds cross-field error when maxMembers < minMembers', () => {
    const errors = validateFormStep(3, { maxMembers: '2', minMembers: '5' });
    expect(errors).toHaveProperty('maxMembers');
  });

  it('step 3 passes when maxMembers >= minMembers', () => {
    const errors = validateFormStep(3, { maxMembers: '5', minMembers: '2' });
    expect(Object.keys(errors)).toHaveLength(0);
  });
});

// ── validateAndTransformFormData ──────────────────────────────────────────────

describe('validateAndTransformFormData', () => {
  it('returns success with correctly transformed data', () => {
    const result = validateAndTransformFormData({ ...VALID_FORM });
    expect(result.success).toBe(true);
    if (result.success) {
      // contribution_amount should be in stroops
      expect(result.data.contribution_amount).toBe(10 * STROOPS_PER_XLM);
      expect(result.data.max_members).toBe(5);
      expect(result.data.min_members).toBe(2);
    }
  });

  it('returns failure with errors for invalid data', () => {
    const result = validateAndTransformFormData({ ...VALID_FORM, name: 'AB' });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.errors).toHaveProperty('name');
    }
  });

  it('converts contribution amount to stroops correctly', () => {
    const result = validateAndTransformFormData({ ...VALID_FORM, contributionAmount: '1' });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.contribution_amount).toBe(STROOPS_PER_XLM);
    }
  });
});

// ── groupDataSchema ───────────────────────────────────────────────────────────

describe('groupDataSchema', () => {
  const validGroupData = {
    name: 'Stellar Savers',
    description: 'A test savings group',
    image_url: '',
    contribution_amount: 10 * STROOPS_PER_XLM,
    cycle_duration: VALID_CYCLE_DURATIONS[0],
    max_members: 5,
    min_members: 2,
    insuranceEnabled: false,
    insurancePremiumRate: 5,
  };

  it('accepts valid group data', () => {
    expect(() => groupDataSchema.parse(validGroupData)).not.toThrow();
  });

  it('rejects non-positive contribution_amount', () => {
    expect(() => groupDataSchema.parse({ ...validGroupData, contribution_amount: 0 })).toThrow();
  });

  it('rejects max_members exceeding limit', () => {
    expect(() =>
      groupDataSchema.parse({ ...validGroupData, max_members: MAX_MEMBERS_LIMIT + 1 })
    ).toThrow();
  });

  it('rejects invalid cycle_duration', () => {
    expect(() =>
      groupDataSchema.parse({ ...validGroupData, cycle_duration: 999 })
    ).toThrow();
  });
});

// ── validateContributionAmount ────────────────────────────────────────────────

describe('validateContributionAmount', () => {
  it('returns null for a valid amount', () => {
    expect(validateContributionAmount('10')).toBeNull();
  });

  it('returns error for empty string', () => {
    expect(validateContributionAmount('')).not.toBeNull();
  });

  it('returns error for non-numeric input', () => {
    expect(validateContributionAmount('abc')).not.toBeNull();
  });

  it('returns error for zero', () => {
    expect(validateContributionAmount('0')).not.toBeNull();
  });

  it('returns error for negative value', () => {
    expect(validateContributionAmount('-5')).not.toBeNull();
  });

  it('returns error when below minimum', () => {
    const msg = validateContributionAmount(String(MIN_CONTRIBUTION_XLM - 0.01));
    expect(msg).not.toBeNull();
    expect(msg?.key).toContain('min');
  });

  it('returns error when above maximum', () => {
    const msg = validateContributionAmount(String(MAX_CONTRIBUTION_XLM + 1));
    expect(msg).not.toBeNull();
    expect(msg?.key).toContain('max');
  });

  it('accepts amount at exactly the minimum', () => {
    expect(validateContributionAmount(String(MIN_CONTRIBUTION_XLM))).toBeNull();
  });

  it('accepts amount at exactly the maximum', () => {
    expect(validateContributionAmount(String(MAX_CONTRIBUTION_XLM))).toBeNull();
  });

  it('respects custom limits', () => {
    const msg = validateContributionAmount('5', { min: 10, max: 100 });
    expect(msg).not.toBeNull();
  });
});

// ── validateScheduledContribution ────────────────────────────────────────────

describe('validateScheduledContribution', () => {
  const future = new Date(Date.now() + 60 * 60_000).toISOString();
  const past = new Date(Date.now() - 60 * 60_000).toISOString();

  it('returns null for valid future-dated contribution', () => {
    expect(validateScheduledContribution({ amount: '10', scheduledDate: future })).toBeNull();
  });

  it('returns error for missing amount', () => {
    expect(validateScheduledContribution({ amount: '', scheduledDate: future })).not.toBeNull();
  });

  it('returns error for zero amount', () => {
    expect(validateScheduledContribution({ amount: '0', scheduledDate: future })).not.toBeNull();
  });

  it('returns error for missing date', () => {
    expect(validateScheduledContribution({ amount: '10', scheduledDate: '' })).not.toBeNull();
  });

  it('returns error for date in the past', () => {
    expect(validateScheduledContribution({ amount: '10', scheduledDate: past })).not.toBeNull();
  });

  it('error key contains "futureDate" for past date', () => {
    const msg = validateScheduledContribution({ amount: '10', scheduledDate: past });
    expect(msg?.key).toContain('futureDate');
  });

  it('uses injectable clock for testability', () => {
    const fakeNow = new Date('2025-01-01T12:00:00Z');
    const slightlyBefore = new Date('2025-01-01T11:59:00Z').toISOString();
    const msg = validateScheduledContribution(
      { amount: '10', scheduledDate: slightlyBefore },
      fakeNow
    );
    expect(msg).not.toBeNull();
  });
});

// ── translateValidationMessage ────────────────────────────────────────────────

describe('translateValidationMessage', () => {
  it('falls back to defaultMessage when i18n is not initialized', () => {
    const msg = {
      key: 'some.key',
      defaultMessage: 'Please enter a valid amount.',
    };
    expect(translateValidationMessage(msg)).toBe('Please enter a valid amount.');
  });

  it('interpolates values in the default message', () => {
    const msg = validateContributionAmount(String(MIN_CONTRIBUTION_XLM - 0.01));
    expect(msg).not.toBeNull();
    const text = translateValidationMessage(msg!);
    expect(text).toContain(String(MIN_CONTRIBUTION_XLM));
  });
});

// ── guardianAddressSchema ─────────────────────────────────────────────────────

describe('guardianAddressSchema', () => {
  const validAddr = 'G' + 'A'.repeat(55);

  it('accepts a valid Stellar address', () => {
    expect(guardianAddressSchema.safeParse(validAddr).success).toBe(true);
  });

  it('rejects address not starting with G', () => {
    expect(guardianAddressSchema.safeParse('S' + 'A'.repeat(55)).success).toBe(false);
  });

  it('rejects address that is too short', () => {
    expect(guardianAddressSchema.safeParse('G' + 'A'.repeat(50)).success).toBe(false);
  });

  it('rejects address with invalid characters (digit 0)', () => {
    expect(guardianAddressSchema.safeParse('G' + '0'.repeat(55)).success).toBe(false);
  });

  it('trims whitespace before validating', () => {
    expect(guardianAddressSchema.safeParse('  ' + validAddr + '  ').success).toBe(true);
  });
});

// ── validateGuardianAddress ───────────────────────────────────────────────────

describe('validateGuardianAddress', () => {
  const owner = 'G' + 'A'.repeat(55);
  const guardian1 = 'G' + 'B'.repeat(55);
  const guardian2 = 'G' + 'C'.repeat(55);
  const ctx = { ownerAddress: owner, guardians: [guardian1] };

  it('returns null for a valid new guardian', () => {
    expect(validateGuardianAddress(guardian2, ctx)).toBeNull();
  });

  it('returns invalid-address error for malformed address', () => {
    expect(validateGuardianAddress('INVALID', ctx)).toBe(RECOVERY_MESSAGES.invalidAddress);
  });

  it('returns self-guardian error when adding owner address', () => {
    expect(validateGuardianAddress(owner, ctx)).toBe(RECOVERY_MESSAGES.selfGuardian);
  });

  it('returns duplicate error when address already a guardian', () => {
    expect(validateGuardianAddress(guardian1, ctx)).toBe(RECOVERY_MESSAGES.duplicateGuardian);
  });
});

// ── validateThreshold ─────────────────────────────────────────────────────────

describe('validateThreshold', () => {
  it('returns null when threshold equals guardian count', () => {
    expect(validateThreshold(3, 3)).toBeNull();
  });

  it('returns null when threshold is below guardian count', () => {
    expect(validateThreshold(2, 3)).toBeNull();
  });

  it('returns error when threshold exceeds guardian count', () => {
    expect(validateThreshold(4, 3)).not.toBeNull();
  });

  it('returns null when guardian count is zero (no constraint)', () => {
    expect(validateThreshold(1, 0)).toBeNull();
  });

  it('error message includes both values', () => {
    const msg = validateThreshold(5, 3)!;
    expect(msg).toContain('5');
    expect(msg).toContain('3');
  });
});
