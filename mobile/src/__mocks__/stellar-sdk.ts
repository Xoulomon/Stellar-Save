/**
 * Mock for `@stellar/stellar-sdk` and `stellar-sdk` used in mobile unit tests.
 */

export const Networks = {
  TESTNET: 'Test SDF Network ; September 2015',
  PUBLIC: 'Public Global Stellar Network ; September 2015',
} as const;

let randomCounter = 0;

export class Keypair {
  private readonly _secret: string;
  private readonly _publicKey: string;

  private constructor(secret: string, publicKey: string) {
    this._secret = secret;
    this._publicKey = publicKey;
  }

  static random(): Keypair {
    randomCounter += 1;
    const suffix = String(randomCounter).padStart(4, '0');
    const secret = `S${'A'.repeat(51)}${suffix}`;
    const pub = `G${'B'.repeat(51)}${suffix}`;
    return new Keypair(secret, pub);
  }

  static fromSecret(secret: string): Keypair {
    if (!secret || !secret.startsWith('S') || secret.length < 10) {
      throw new Error('Invalid Stellar secret key');
    }
    const pub = `G${secret.slice(1)}`;
    return new Keypair(secret, pub);
  }

  publicKey(): string {
    return this._publicKey;
  }

  secret(): string {
    return this._secret;
  }
}

export interface MockOperation {
  type: 'manageData';
  name: string;
  value: Buffer | string;
}

export const Operation = {
  manageData(opts: { name: string; value: Buffer | string }): MockOperation {
    return { type: 'manageData', ...opts };
  },
};

export interface MockTransaction {
  xdr: string;
  networkPassphrase: string;
  operations: MockOperation[];
  signers: string[];
  sign(keypair: Keypair): void;
  toXDR(): string;
}

export class TransactionBuilder {
  private readonly operations: MockOperation[] = [];
  private readonly networkPassphrase: string;

  constructor(_account: unknown, opts: { fee: string; networkPassphrase: string }) {
    this.networkPassphrase = opts.networkPassphrase;
  }

  setTimeout(_seconds: number): this {
    return this;
  }

  addOperation(op: MockOperation): this {
    this.operations.push(op);
    return this;
  }

  build(): MockTransaction {
    const signers: string[] = [];
    const ops = [...this.operations];
    const networkPassphrase = this.networkPassphrase;
    return {
      xdr: `UNSIGNED:${ops.map((o) => o.name).join(',')}`,
      networkPassphrase,
      operations: ops,
      signers,
      sign(kp: Keypair) {
        signers.push(kp.publicKey());
      },
      toXDR() {
        return `SIGNED:${ops.map((o) => o.name).join(',')}:${signers.join(',')}`;
      },
    };
  }

  static fromXDR(xdrString: string, networkPassphrase: string): MockTransaction {
    if (!xdrString || xdrString === 'INVALID_XDR') {
      throw new Error('Malformed XDR');
    }
    const signers: string[] = [];
    return {
      xdr: xdrString,
      networkPassphrase,
      operations: [],
      signers,
      sign(kp: Keypair) {
        signers.push(kp.publicKey());
      },
      toXDR() {
        return `SIGNED(${xdrString}|${networkPassphrase}|${signers.join(',')})`;
      },
    };
  }
}

export interface MockAccountBalance {
  asset_type: string;
  balance: string;
}

export interface MockAccountResponse {
  accountId: string;
  balances: MockAccountBalance[];
}

interface HorizonBehavior {
  loadAccountImpl: (publicKey: string) => Promise<MockAccountResponse>;
  submitTransactionImpl: (tx: MockTransaction) => Promise<{ hash: string }>;
  submittedTransactions: MockTransaction[];
}

const defaultLoadAccount = async (publicKey: string): Promise<MockAccountResponse> => ({
  accountId: publicKey,
  balances: [{ asset_type: 'native', balance: '250.5000000' }],
});

const defaultSubmitTransaction = async (): Promise<{ hash: string }> => ({
  hash: 'mock-tx-hash-0001',
});

const horizonState: HorizonBehavior = {
  loadAccountImpl: defaultLoadAccount,
  submitTransactionImpl: defaultSubmitTransaction,
  submittedTransactions: [],
};

export const Horizon = {
  Server: class MockHorizonServer {
    readonly serverUrl: string;

    constructor(serverUrl: string) {
      this.serverUrl = serverUrl;
    }

    async loadAccount(publicKey: string): Promise<MockAccountResponse> {
      return horizonState.loadAccountImpl(publicKey);
    }

    async submitTransaction(tx: MockTransaction): Promise<{ hash: string }> {
      horizonState.submittedTransactions.push(tx);
      return horizonState.submitTransactionImpl(tx);
    }
  },
};

export const Asset = {
  native: () => ({ code: 'XLM' }),
};

// eslint-disable-next-line @typescript-eslint/no-namespace
export namespace xdr {
  export type Operation = MockOperation;
}

export function __configureHorizon(
  partial: Partial<Pick<HorizonBehavior, 'loadAccountImpl' | 'submitTransactionImpl'>>
): void {
  Object.assign(horizonState, partial);
}

export function __getSubmittedTransactions(): MockTransaction[] {
  return [...horizonState.submittedTransactions];
}

export function __reset(): void {
  randomCounter = 0;
  horizonState.loadAccountImpl = defaultLoadAccount;
  horizonState.submitTransactionImpl = defaultSubmitTransaction;
  horizonState.submittedTransactions.length = 0;
}
