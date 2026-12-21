/**
 * AML (Anti-Money Laundering) Service
 * Issue #2244 — Isolate compliance logic in module with provider interface
 * 
 * This module provides:
 * - Isolated compliance logic in a dedicated service class
 * - Provider interface for pluggable AML screening implementations
 * - Support for multiple AML providers (mock, production services)
 * - Comprehensive flagged case testing
 */

import { randomUUID } from 'crypto';
import { config } from './config';

// ── Types ─────────────────────────────────────────────────────────────────────

export enum RiskLevel {
  LOW = 'LOW',
  MEDIUM = 'MEDIUM',
  HIGH = 'HIGH',
  CRITICAL = 'CRITICAL',
}

export type FlagReason =
  | 'sanctioned_address'
  | 'high_value'
  | 'rapid_succession'
  | 'blacklist_match'
  | 'geographic_risk'
  | 'pattern_anomaly';

export interface ComplianceFlag {
  id: string;
  address: string;
  txHash: string;
  riskLevel: RiskLevel;
  reasons: FlagReason[];
  timestamp: string;
  reviewed: boolean;
  reviewedBy?: string;
  decision?: 'approved' | 'rejected';
  notes?: string;
  metadata?: Record<string, unknown>;
}

export interface AmlCheckResult {
  flagged: boolean;
  riskLevel: RiskLevel;
  reasons: FlagReason[];
  metadata?: Record<string, unknown>;
}

export interface TransactionContext {
  address: string;
  txHash: string;
  amount: number;
  timestamp?: number;
  metadata?: Record<string, unknown>;
}

// ── Provider Interface ────────────────────────────────────────────────────────

/**
 * Interface for AML screening providers.
 * Implement this interface to integrate with external AML services
 * (e.g., Chainalysis, Elliptic, TRM Labs, Coinfirm).
 */
export interface IAmlProvider {
  /**
   * Screen a transaction for AML compliance risks.
   * @returns AmlCheckResult with flagging status and risk assessment
   */
  screenTransaction(context: TransactionContext): Promise<AmlCheckResult>;

  /**
   * Check if an address is on a sanctions list.
   * @returns true if address is sanctioned
   */
  isSanctioned(address: string): Promise<boolean>;

  /**
   * Get provider name for logging/auditing.
   */
  getProviderName(): string;
}

// ── Mock Provider Implementation ──────────────────────────────────────────────

export const MOCK_SANCTIONED_ADDRESSES = new Set<string>([
  'GBADsanctioned1XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX',
  'GBADsanctioned2XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX',
  'GBADBLACKLIST3XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX',
]);

/**
 * Mock AML provider for testing and development.
 * Uses simple rule-based screening without external API calls.
 */
export class MockAmlProvider implements IAmlProvider {
  private readonly highValueThreshold: number;
  private readonly rapidSuccessionWindow: number;
  private readonly rapidSuccessionCount: number;
  private readonly recentTxTimestamps: Map<string, number[]> = new Map();

  constructor(
    highValueThreshold = config.aml.highValueThreshold,
    rapidSuccessionWindowMs = config.aml.rapidSuccessionWindowMs,
    rapidSuccessionCount = config.aml.rapidSuccessionCount
  ) {
    this.highValueThreshold = highValueThreshold;
    this.rapidSuccessionWindow = rapidSuccessionWindowMs;
    this.rapidSuccessionCount = rapidSuccessionCount;
  }

  async screenTransaction(context: TransactionContext): Promise<AmlCheckResult> {
    const reasons: FlagReason[] = [];
    const metadata: Record<string, unknown> = {};

    // Check sanctions list
    if (await this.isSanctioned(context.address)) {
      reasons.push('sanctioned_address');
      metadata.sanctionSource = 'mock_sanctions_list';
    }

    // Check high value threshold
    if (context.amount > this.highValueThreshold) {
      reasons.push('high_value');
      metadata.threshold = this.highValueThreshold;
      metadata.amount = context.amount;
    }

    // Check rapid succession
    const now = context.timestamp || Date.now();
    const timestamps = (this.recentTxTimestamps.get(context.address) ?? []).filter(
      (t) => now - t < this.rapidSuccessionWindow
    );
    timestamps.push(now);
    this.recentTxTimestamps.set(context.address, timestamps);

    if (timestamps.length >= this.rapidSuccessionCount) {
      reasons.push('rapid_succession');
      metadata.transactionCount = timestamps.length;
      metadata.windowMs = this.rapidSuccessionWindow;
    }

    const flagged = reasons.length > 0;
    const riskLevel = this.calculateRiskLevel(reasons);

    return { flagged, riskLevel, reasons, metadata };
  }

  async isSanctioned(address: string): Promise<boolean> {
    return MOCK_SANCTIONED_ADDRESSES.has(address);
  }

  getProviderName(): string {
    return 'MockAmlProvider';
  }

  private calculateRiskLevel(reasons: FlagReason[]): RiskLevel {
    if (reasons.includes('sanctioned_address')) {
      return RiskLevel.CRITICAL;
    }

    if (reasons.includes('rapid_succession') && reasons.includes('high_value')) {
      return RiskLevel.HIGH;
    }

    if (reasons.includes('high_value') || reasons.includes('rapid_succession')) {
      return RiskLevel.MEDIUM;
    }

    return RiskLevel.LOW;
  }

  /**
   * Clear transaction history for testing purposes.
   */
  clearHistory(): void {
    this.recentTxTimestamps.clear();
  }
}

// ── AML Service (Facade) ──────────────────────────────────────────────────────

/**
 * AML Compliance Service
 * Provides a unified interface for AML screening using pluggable providers.
 */
export class AmlService {
  private readonly provider: IAmlProvider;
  private readonly flagStore: ComplianceFlag[] = [];

  constructor(provider?: IAmlProvider) {
    this.provider = provider ?? new MockAmlProvider();
  }

  /**
   * Screen a transaction for AML compliance.
   * Automatically creates a compliance flag if the transaction is flagged.
   */
  async screenTransaction(context: TransactionContext): Promise<AmlCheckResult> {
    const result = await this.provider.screenTransaction(context);

    // Auto-create compliance flag if transaction is flagged
    if (result.flagged) {
      this.flagTransaction(context.address, context.txHash, result);
    }

    return result;
  }

  /**
   * Check if an address is on a sanctions list.
   */
  async isSanctioned(address: string): Promise<boolean> {
    return this.provider.isSanctioned(address);
  }

  /**
   * Create a compliance flag for a transaction.
   */
  flagTransaction(address: string, txHash: string, result: AmlCheckResult): ComplianceFlag {
    const flag: ComplianceFlag = {
      id: randomUUID(),
      address,
      txHash,
      riskLevel: result.riskLevel,
      reasons: result.reasons,
      timestamp: new Date().toISOString(),
      reviewed: false,
      metadata: result.metadata,
    };

    this.flagStore.push(flag);
    return flag;
  }

  /**
   * Get all unreviewed flagged transactions.
   */
  getFlaggedTransactions(): ComplianceFlag[] {
    return this.flagStore.filter((f) => !f.reviewed);
  }

  /**
   * Get all flagged transactions (reviewed and unreviewed).
   */
  getAllFlags(): ComplianceFlag[] {
    return [...this.flagStore];
  }

  /**
   * Get a specific compliance flag by ID.
   */
  getFlag(id: string): ComplianceFlag | undefined {
    return this.flagStore.find((f) => f.id === id);
  }

  /**
   * Review a compliance flag and make a decision.
   */
  reviewFlag(
    id: string,
    reviewedBy: string,
    decision: 'approved' | 'rejected',
    notes?: string
  ): void {
    const flag = this.flagStore.find((f) => f.id === id);
    if (!flag) throw new Error(`Flag ${id} not found`);

    flag.reviewed = true;
    flag.reviewedBy = reviewedBy;
    flag.decision = decision;
    flag.notes = notes;
  }

  /**
   * Get audit log of all compliance flags (alias for getAllFlags).
   */
  getAuditLog(): ComplianceFlag[] {
    return this.getAllFlags();
  }

  /**
   * Get provider name for logging/monitoring.
   */
  getProviderName(): string {
    return this.provider.getProviderName();
  }

  /**
   * Get flags by risk level.
   */
  getFlagsByRiskLevel(riskLevel: RiskLevel): ComplianceFlag[] {
    return this.flagStore.filter((f) => f.riskLevel === riskLevel);
  }

  /**
   * Get flags by address.
   */
  getFlagsByAddress(address: string): ComplianceFlag[] {
    return this.flagStore.filter((f) => f.address === address);
  }
}

// ── Default Export ────────────────────────────────────────────────────────────

// Export default service instance for backward compatibility
export const defaultAmlService = new AmlService();

// Export legacy functions that delegate to default service
export const screenTransaction = (
  address: string,
  txHash: string,
  amount: number
): Promise<AmlCheckResult> => {
  return defaultAmlService.screenTransaction({ address, txHash, amount });
};

export const flagTransaction = (
  address: string,
  txHash: string,
  result: AmlCheckResult
): ComplianceFlag => {
  return defaultAmlService.flagTransaction(address, txHash, result);
};

export const getFlaggedTransactions = (): ComplianceFlag[] => {
  return defaultAmlService.getFlaggedTransactions();
};

export const reviewFlag = (
  id: string,
  reviewedBy: string,
  decision: 'approved' | 'rejected',
  notes?: string
): void => {
  return defaultAmlService.reviewFlag(id, reviewedBy, decision, notes);
};

export const getAuditLog = (): ComplianceFlag[] => {
  return defaultAmlService.getAuditLog();
};
